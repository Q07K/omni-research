import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const marketplacePath = join(root, '.agents', 'plugins', 'marketplace.json');
const projectConfigPath = join(root, '.codex', 'config.toml');
const pluginName = 'omni-research';
const pluginId = 'omni-research@omni-research-marketplace';

async function install() {
  const marketplace = JSON.parse(readFileSync(marketplacePath, 'utf8'));
  const projectConfig = readFileSync(projectConfigPath, 'utf8');
  if (marketplace.name !== 'omni-research-marketplace' || !marketplace.plugins.some(({ name }) => name === pluginName) ||
      !projectConfig.includes(`[plugins."${pluginId}"]`)) {
    throw new Error('Run this installer from the new-project ZIP.');
  }
  const manifestPath = join(root, 'plugins', pluginName, 'plugin.json');
  const { version } = JSON.parse(readFileSync(manifestPath, 'utf8'));

  const server = spawn('codex', ['app-server', '--listen', 'stdio://'], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  let nextId = 0;
  const pending = new Map();
  const lines = createInterface({ input: server.stdout });
  const failPending = (error) => {
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  server.on('error', failPending);
  server.stdin.on('error', failPending);
  server.on('exit', (code) => failPending(new Error(`Codex app server exited (${code}).`)));
  lines.on('line', (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });

  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Codex did not respond to ${method}.`));
      }, 30_000);
      pending.set(id, {
        resolve(result) { clearTimeout(timeout); resolve(result); },
        reject(error) { clearTimeout(timeout); reject(error); },
      });
      server.stdin.write(JSON.stringify({ id, method, params }) + '\n', (error) => {
        if (!error) return;
        pending.get(id)?.reject(error);
        pending.delete(id);
      });
    });
  }

  try {
    await call('initialize', { clientInfo: { name: 'omni_research_pilot', version }, capabilities: { experimentalApi: true } });
    server.stdin.write('{"method":"initialized"}\n');
    const { config } = await call('config/read', { cwd: root, includeLayers: false });
    if (config?.plugins?.[pluginId]?.enabled !== true) {
      throw new Error('Open Codex in the pilot project, trust this folder, then retry the installer.');
    }
    try {
      await call('plugin/install', { marketplacePath, pluginName });
    } finally {
      await call('config/value/write', { keyPath: `plugins."${pluginId}".enabled`, value: false, mergeStrategy: 'replace' });
    }
    const { config: scoped } = await call('config/read', { cwd: root, includeLayers: false });
    if (scoped?.plugins?.[pluginId]?.enabled !== true) {
      throw new Error('Codex did not load the pilot project settings. Check whether the project is trusted.');
    }
    console.log('Omni Research is installed and enabled for this pilot project.');
  } finally {
    lines.close();
    server.stdin.end();
    server.kill();
  }
}

try {
  await install();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

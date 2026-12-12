#Requires -Version 7.0
param(
    [Parameter(Mandatory = $true)]
    [string] $OutputPath
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$outputFile = [IO.Path]::GetFullPath($OutputPath, (Get-Location).Path)
$entries = [ordered]@{
    '.agents/plugins/marketplace.json' = '.agents/plugins/marketplace.json'
    '.codex/config.toml' = 'setup/new-project.config.toml'
    'README.md' = 'README.md'
    'README.ko.md' = 'README.ko.md'
    'CONTRIBUTING.md' = 'CONTRIBUTING.md'
    'examples/si-kilogram/research.json' = 'examples/si-kilogram/research.json'
    'examples/si-kilogram/report.md' = 'examples/si-kilogram/report.md'
    'examples/si-kilogram-frontier/research.json' = 'examples/si-kilogram-frontier/research.json'
    'examples/si-kilogram-frontier/report.md' = 'examples/si-kilogram-frontier/report.md'
    'scripts/install-pilot.mjs' = 'scripts/install-pilot.mjs'
    'tests/research-bundle.test.mjs' = 'tests/research-bundle.test.mjs'
    'tests/research-workflows.test.mjs' = 'tests/research-workflows.test.mjs'
    'tests/research-team.test.mjs' = 'tests/research-team.test.mjs'
    'tests/research-evaluation.mjs' = 'tests/research-evaluation.mjs'
    'tests/research-evaluation-run.mjs' = 'tests/research-evaluation-run.mjs'
    'tests/research-evaluation.test.mjs' = 'tests/research-evaluation.test.mjs'
    'tests/research-evaluation-cases.json' = 'tests/research-evaluation-cases.json'
    'tests/research-evaluation-results.md' = 'tests/research-evaluation-results.md'
    'tests/CASE_MATRIX.md' = 'tests/CASE_MATRIX.md'
}

$pluginRoot = Join-Path $repoRoot 'plugins/omni-research'
foreach ($file in Get-ChildItem -LiteralPath $pluginRoot -Recurse -File) {
    $relativePath = [IO.Path]::GetRelativePath($repoRoot, $file.FullName).Replace('\', '/')
    $entries.Add($relativePath, $relativePath)
}

foreach ($source in $entries.Values) {
    if (!(Test-Path -LiteralPath (Join-Path $repoRoot $source) -PathType Leaf)) {
        throw "Missing release file: $source"
    }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::Open($outputFile, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($entry in $entries.GetEnumerator()) {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive, (Join-Path $repoRoot $entry.Value), $entry.Key, [IO.Compression.CompressionLevel]::Optimal
        )
    }
} finally {
    $archive.Dispose()
}

Write-Output $outputFile

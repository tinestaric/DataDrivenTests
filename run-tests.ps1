# Script to run BC Replay tests with custom reporter
param(
    [Parameter(Mandatory=$true)]
    [string]$StartAddress,
    
    [Parameter()]
    [string]$Tests = ".\PageScripts\*.yml",
    
    [Parameter()]
    [switch]$Headed,
    
    [Parameter()]
    [ValidateSet('Windows','AAD','UserPassword')]
    [string]$Authentication = "Windows",
    
    [Parameter()]
    [string]$UserNameKey,
    
    [Parameter()]
    [string]$PasswordKey
)

# Get the script directory
$scriptDir = Split-Path -Parent -Path $MyInvocation.MyCommand.Definition
$bcReplayDir = Join-Path $scriptDir "microsoft-bc-replay-0.1.76\microsoft-bc-replay-0.1.76"

# Set environment variables for BC Replay
$env:BC_PLAYER_TESTDIR = Join-Path $bcReplayDir "package\player"
$env:BC_PLAYER_WORKINGDIR = $scriptDir
$env:BC_PLAYER_TESTS = $Tests
$env:BC_PLAYER_STARTADDRESS = $StartAddress
$env:BC_PLAYER_AUTH = $Authentication
$env:BC_PLAYER_REPORTER = Join-Path $scriptDir "custom-reporter.js"

if ($UserNameKey) {
    if (!(Get-Item env:$UserNameKey -ErrorAction Ignore).Value) {
        throw "The specified UserNameKey '$($UserNameKey)' environment variable has not been set."
    }
    $env:BC_PLAYER_USERNAME_KEY = $UserNameKey
}

if ($PasswordKey) {
    if (!(Get-Item env:$PasswordKey -ErrorAction Ignore).Value) {
        throw "The specified PasswordKey '$($PasswordKey)' environment variable has not been set."
    }
    $env:BC_PLAYER_PASSWORD_KEY = $PasswordKey
}

# Build the replay command
$replayScript = Join-Path $bcReplayDir "package\Replay.ps1"

# Get all matching test files
$testFiles = Get-ChildItem -Path $Tests | Select-Object -ExpandProperty FullName

if (-not $testFiles) {
    Write-Error "No test files found matching pattern: $Tests"
    exit 1
}

Write-Host "Running tests with custom reporter..."
Write-Host "Found test files:"
$testFiles | ForEach-Object { Write-Host "  $_" }
Write-Host "Start address: $StartAddress"
Write-Host "Authentication: $Authentication"

# Run each test file individually
foreach ($testFile in $testFiles) {
    Write-Host "`nRunning test file: $testFile"
    
    # Build parameters hashtable for splatting
    $replayParams = @{
        Tests = $testFile
        StartAddress = $StartAddress
    }
    
    # Add optional parameters
    if ($Headed) {
        $replayParams['Headed'] = $true
    }
    
    if ($Authentication -ne "Windows") {
        $replayParams['Authentication'] = $Authentication
    }
    
    if ($UserNameKey) {
        $replayParams['UserNameKey'] = $UserNameKey
    }
    
    if ($PasswordKey) {
        $replayParams['PasswordKey'] = $PasswordKey
    }

    # Run the test
    & $replayScript @replayParams

    # Check if test passed
    if ($LASTEXITCODE -ne 0) {
        Write-Error ("Test failed with exit code {0}: {1}" -f $LASTEXITCODE, $testFile)
        exit $LASTEXITCODE
    }
}

Write-Host "`nAll tests completed. Check test-results directory for detailed execution logs." 
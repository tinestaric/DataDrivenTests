#!/usr/bin/env pwsh
#--------------------------------------------------------------------------
# Copyright (c) Microsoft Corporation.
# Licensed under the MIT License.
#--------------------------------------------------------------------------

<#
.SYNOPSIS
Runs the test recordings using the Playwright test runner against an Business Central environment.
.DESCRIPTION
This script runs the test recordings using the Playwright test runner against an Business Central environment.

.PARAMETER Tests
(mandatory) A file globber pattern of the tests that should be run.
.PARAMETER StartAddress
(mandatory) The Business Central URL to run the tests against.
.PARAMETER Headed
(optional) Run the tests in headed mode i.e. display the executing browser.
.PARAMETER UseClientService
(optional) Use server side replay instead of a browser to run the tests.
.PARAMETER ResultDir
(optional) The directory where the test results should be saved. Defaults to the current working directory. It does not support multi-factor authentication. Use an account that requires only a username and password to sign in for your tests.
.PARAMETER Authentication
(optional) The authentication method to use. Valid values are 'Windows', 'AAD', 'UserPassword'. Defaults to 'Windows'.
.PARAMETER UserNameKey
(optional) The environment variable that contains the username to use for authentication. When -Authentication is set to AAD or UserPassword then a user name and password must be given. These must be transferred as environment variables and -UserNameKey and -PasswordKey are used to specify which env variables contains these.
.PARAMETER PasswordKey
(optional) The environment variable that contains the password to use for authentication. When -Authentication is set to AAD or UserPassword then a user name and password must be given. These must be transferred as environment variables and -UserNameKey and -PasswordKey are used to specify which env variables contains these.
#>
[CmdletBinding()]
param (
    [Parameter(Mandatory=$true, Position=0)]
    [string]
    $Tests,

    [Parameter(Mandatory=$true)]
    [string]
    $StartAddress,
    
    [Parameter()]
    [switch]
    $Headed,

    [Parameter()]
    [switch]
    $UseServerReplay,

    [Parameter()]
    [string]
    $ResultDir,

    [Parameter()]
    [string]
    [ValidateSet('Windows','AAD','UserPassword')]
    $Authentication,

    [Parameter()]
    [string]
    $UserNameKey,

    [Parameter()]
    [string]
    $PasswordKey
)

$PSScriptRoot = Split-Path -Parent -Path $MyInvocation.MyCommand.Definition

$WorkingDir = Get-Location
$OutputDir = Join-Path -Path $WorkingDir -ChildPath "test-results"

${env:bc-player-testDir} = $PSScriptRoot + "\player"
${env:bc-player-workingDir} = $WorkingDir
${env:bc-player-tests} = $Tests

if($ResultDir) {
    ${env:bc-player-resultDir} = Resolve-Path $ResultDir
}

if($StartAddress) {
    ${env:bc-player-startAddress} = $StartAddress
}

if($Authentication) {
    ${env:bc-player-auth} = $Authentication
}

if($UserNameKey) {
    if(!(Get-Item env:$UserNameKey -ErrorAction Ignore).Value) {
        throw "The specified UserNameKey '$($UserNameKey)' environment variable hos not been set."
    }
    ${env:bc-player-username-key} = $UserNameKey
}

if($PasswordKey) {
    if(!(Get-Item env:$PasswordKey -ErrorAction Ignore).Value) {
        throw "The specified PasswordKey '$($PasswordKey)' environment variable hos not been set."
    }
    ${env:bc-player-password-key} = $PasswordKey
}

$PlayerSpec = (Join-Path $PSScriptRoot "player/dist/player.spec.js").Replace('\', '/')
$ConfigFile = (Join-Path $PSScriptRoot "player/dist/playwright.config.js").Replace('\', '/')

if ($UseServerReplay) {
    Write-Host "Caution: This is an experimental feature, not yet fully supported!" -ForegroundColor "Yellow"
    $ConfigFile = (Join-Path $PSScriptRoot "player/dist/clientservice.config.js").Replace('\', '/')
    ${env:bc-player-dotnet-replay-dll} =  (Join-Path $PSScriptRoot "dist\assets\dotnet-replay\Microsoft.BusinessCentral.Replay.dll")
    ${env:bc-player-serverreplay} = "true"
}

Write-Host "PS: PlayerSpec=$PlayerSpec"
Write-Host "PS: ConfigFile=$ConfigFile"

$npxargs = @()

if ($Headed -and -not $UseClientService) {
    $npxargs += "--headed"
}

if ($Debug) {
    $npxargs += "--debug"
}

# Install the browser binaries that the test runner needs
npx playwright install

# Run the tests
npx playwright test "$PlayerSpec" --config "$ConfigFile" --output "$OutputDir" $npxargs

$TestPass = $?

if ($TestPass -ne "True") {throw "One or more test recordings failed."}
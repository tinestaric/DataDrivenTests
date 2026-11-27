"use strict";
/*!
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.playRecording = playRecording;
const fs = __importStar(require("fs"));
const pako = __importStar(require("pako"));
const YAML = __importStar(require("yaml"));
const test_1 = require("@playwright/test");
const url_1 = require("url");
const Recording_1 = require("./Recording");
const utils_1 = require("./utils");
const child_process_1 = require("child_process");
const navigationTimeout = 120000;
async function playRecording(baseStartAddress, page, auth, testInfo, info, clientServiceInfo = null) {
    const useServerReplay = clientServiceInfo?.use ?? false;
    const recording = (0, Recording_1.loadRecording)(info.path);
    const startAddress = buildStartAddress(baseStartAddress, recording.start);
    if (recording.test) {
        if (recording.test.fail) {
            test_1.test.fail(true, recording.test.fail);
        }
        else if (recording.test.fixme) {
            test_1.test.fixme(true, recording.test.fixme);
        }
        else if (recording.test.skip) {
            test_1.test.skip(true, recording.test.skip);
        }
    }
    if (recording.timeout) {
        test_1.test.setTimeout(recording.timeout * 1000);
    }
    const log = { start: new Date() };
    const start = performance.now();
    const logPath = testInfo.outputPath("replay-log.yml");
    if (!useServerReplay) {
        await navigateAndAuthenticate(page, startAddress, auth);
        await page.evaluate(() => {
            return new Promise((resolve) => setTimeout(resolve, 200));
        });
    }
    const playerResult = await test_1.test.step("Playing recording: " + testInfo.title, async () => {
        if (useServerReplay) {
            const command = `dotnet ${clientServiceInfo.replayDll} -Test "${info.path}" -StartAddress ${baseStartAddress} -Authentication ${auth.type} -UserNameKey "${auth.userNameKey}" -PasswordKey "${auth.passwordKey}" -Timeout ${testInfo.timeout} -TestLog "${logPath}"`;
            try {
                const stdout = (0, child_process_1.execSync)(command, { encoding: "utf8" });
                const playedRecording = YAML.parse(fs.readFileSync(logPath, { encoding: "utf8" }));
                const playerResultJson = stdout.substring(stdout.indexOf("{"));
                const playerResult = JSON.parse(playerResultJson);
                playerResult.recording = playedRecording;
                return playerResult;
            }
            catch (error) {
                console.error(`execSync error: ${error.message}`);
                console.error(`stderr: ${error.stderr?.toString()}`);
            }
            return { recording: recording };
        }
        let result = "suspended";
        result = await startPlay(page, recording);
        while (result === "suspended") {
            result = await resumePlayback(page);
        }
        return result;
    });
    log.duration = Math.round(performance.now() - start);
    let replayLogAsYaml;
    if (!useServerReplay) {
        log.video = await page.video()?.path();
    }
    playerResult.recording.log = log;
    replayLogAsYaml = YAML.stringify(playerResult.recording);
    if (!useServerReplay) {
        fs.writeFileSync(logPath, replayLogAsYaml, { flag: "w" });
    }
    testInfo.attach("Recording", { path: info.path, contentType: "text/plain" });
    testInfo.attach("Replay log", { path: logPath, contentType: "text/plain" });
    const compressed = pako.gzip(replayLogAsYaml, { to: "string" });
    const encoded = urlSafeBase64Encode(compressed);
    const replayLogUrl = new url_1.URL("./do", startAddress);
    const params = new URLSearchParams();
    params.append("open-replaylog", encoded);
    params.append("zip", "1");
    replayLogUrl.hash = params.toString();
    test_1.test.info().annotations.push({ type: "log", description: replayLogUrl.toString() });
    if (playerResult.fileErrors) {
        (0, test_1.expect)(playerResult.fileErrors, "An error occurred loading the recording. See replay log for further file error info.").toBeFalsy();
    }
    if (!(playerResult.stepsReplayed > 0)) {
        (0, test_1.expect)(playerResult.stepsReplayed, "No steps was replayed.").toBeGreaterThan(0);
    }
    if (playerResult.error) {
        (0, test_1.expect)(playerResult.error, "An error occurred during replaying the recording. See replay log for further info.").toBeFalsy();
    }
    if (playerResult.hasWarnings) {
        test_1.test.info().annotations.push({ type: "warning", description: "The test has warnings. See replay log for further info." });
    }
}
async function startPlay(page, recording) {
    return await (0, utils_1.withIgnoreDetachedFrame)(async () => {
        const frame = await awaitFrame(page, navigationTimeout);
        return await frame.evaluate((data) => {
            const DN = window.DN;
            return DN.playRecording(data);
        }, recording);
    }, "suspended");
}
async function resumePlayback(page) {
    await page.waitForNavigation();
    return await (0, utils_1.withIgnoreDetachedFrame)(async () => {
        const frame = await awaitFrame(page, navigationTimeout);
        return await frame.evaluate(async () => {
            const DN = window.DN;
            return DN.resumePlayback();
        });
    }, "suspended");
}
async function awaitFrame(page, timeout) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        const isIdle = await page.evaluate(() => {
            const namespace = window.BC ?? window.DN;
            return namespace?.ExecutionContext?.Instance?.IsIdle();
        });
        if (isIdle) {
            const frames = await page.frames();
            if (frames.length > 1) {
                if (await frames[1].evaluate(() => window.DN?.ExecutionContext?.Instance?.IsIdle())) {
                    return frames[1];
                }
            }
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("awaitFrame timed out");
}
async function navigateAndAuthenticate(page, url, authenticateInfo) {
    await page.goto(url);
    await authenticate(page, url, authenticateInfo);
}
async function authenticate(page, url, authenticateInfo) {
    if (!authenticateInfo) {
        return;
    }
    const usernameKey = authenticateInfo.userNameKey;
    if (!usernameKey) {
        return;
    }
    const passwordKey = authenticateInfo.passwordKey;
    const username = process.env[usernameKey];
    const password = process.env[passwordKey] ?? "";
    if (!username) {
        return;
    }
    switch (authenticateInfo.type) {
        case "aad":
            await aadAuthenticate(page, url, username, password);
            return;
        case "userpassword":
            await userPasswordAuthenticate(page, url, username, password);
            return;
    }
}
async function aadAuthenticate(page, url, email, password) {
    await page.fill("input[type=email]", email);
    await Promise.all([page.waitForNavigation({ timeout: navigationTimeout }), page.click("input[type=submit]", { timeout: navigationTimeout })]);
    await page.waitForFunction(() => document.querySelector("input[type=password]") && document.querySelector("input[type=password]")?.tabIndex !== -1);
    await page.fill("input[type=password]", password);
    await Promise.all([page.waitForNavigation({ timeout: navigationTimeout }), page.click("input[type=submit]", { timeout: navigationTimeout })]);
    if (!page.url().startsWith(url)) {
        await page.locator("input[type=submit]").waitFor();
        await page.locator("input[type=button]").waitFor();
        await Promise.all([page.waitForNavigation({ timeout: navigationTimeout }), page.click("input[type=submit]", { timeout: navigationTimeout })]);
    }
    else {
        await page.waitForNavigation({ timeout: navigationTimeout }).catch();
    }
}
async function userPasswordAuthenticate(page, url, username, password) {
    await page.fill("input[name=UserName]", username);
    await page.fill("input[name=Password]", password);
    await Promise.all([page.click("button[type=submit]", { timeout: navigationTimeout }), page.waitForNavigation({ timeout: navigationTimeout })]);
}
function urlSafeBase64Encode(value) {
    return Buffer.from(value).toString("base64").replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}
function sleep(time) {
    return new Promise(function (resolve) {
        setTimeout(resolve, time);
    });
}
function buildStartAddress(baseStartAddress, startSection) {
    const startAddress = new url_1.URL(baseStartAddress);
    if (startSection) {
        const { profile } = startSection;
        if (profile) {
            startAddress.searchParams.set("profile", profile);
        }
    }
    return startAddress.toString().replaceAll("+", "%20");
}
function OnConsoleMessage(msg) {
    switch (msg.type()) {
        case "startGroup":
            console.group(msg.text());
            break;
        case "startGroupCollapsed":
            console.groupCollapsed(msg.text());
            break;
        case "endGroup":
            console.groupEnd();
        default:
            console.log(msg.text());
    }
}
//# sourceMappingURL=commands.js.map
// SIG // Begin signature block
// SIG // MIIoDQYJKoZIhvcNAQcCoIIn/jCCJ/oCAQExDzANBglg
// SIG // hkgBZQMEAgEFADB3BgorBgEEAYI3AgEEoGkwZzAyBgor
// SIG // BgEEAYI3AgEeMCQCAQEEEBDgyQbOONQRoqMAEEvTUJAC
// SIG // AQACAQACAQACAQACAQAwMTANBglghkgBZQMEAgEFAAQg
// SIG // 0j9lyHGrdKq/b9jPcvpm90ImQPLdGqkDZ4OviLLnTa2g
// SIG // gg12MIIF9DCCA9ygAwIBAgITMwAABARsdAb/VysncgAA
// SIG // AAAEBDANBgkqhkiG9w0BAQsFADB+MQswCQYDVQQGEwJV
// SIG // UzETMBEGA1UECBMKV2FzaGluZ3RvbjEQMA4GA1UEBxMH
// SIG // UmVkbW9uZDEeMBwGA1UEChMVTWljcm9zb2Z0IENvcnBv
// SIG // cmF0aW9uMSgwJgYDVQQDEx9NaWNyb3NvZnQgQ29kZSBT
// SIG // aWduaW5nIFBDQSAyMDExMB4XDTI0MDkxMjIwMTExNFoX
// SIG // DTI1MDkxMTIwMTExNFowdDELMAkGA1UEBhMCVVMxEzAR
// SIG // BgNVBAgTCldhc2hpbmd0b24xEDAOBgNVBAcTB1JlZG1v
// SIG // bmQxHjAcBgNVBAoTFU1pY3Jvc29mdCBDb3Jwb3JhdGlv
// SIG // bjEeMBwGA1UEAxMVTWljcm9zb2Z0IENvcnBvcmF0aW9u
// SIG // MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA
// SIG // tCg32mOdDA6rBBnZSMwxwXegqiDEUFlvQH9Sxww07hY3
// SIG // w7L52tJxLg0mCZjcszQddI6W4NJYb5E9QM319kyyE0l8
// SIG // EvA/pgcxgljDP8E6XIlgVf6W40ms286Cr0azaA1f7vaJ
// SIG // jjNhGsMqOSSSXTZDNnfKs5ENG0bkXeB2q5hrp0qLsm/T
// SIG // WO3oFjeROZVHN2tgETswHR3WKTm6QjnXgGNj+V6rSZJO
// SIG // /WkTqc8NesAo3Up/KjMwgc0e67x9llZLxRyyMWUBE9co
// SIG // T2+pUZqYAUDZ84nR1djnMY3PMDYiA84Gw5JpceeED38O
// SIG // 0cEIvKdX8uG8oQa047+evMfDRr94MG9EWwIDAQABo4IB
// SIG // czCCAW8wHwYDVR0lBBgwFgYKKwYBBAGCN0wIAQYIKwYB
// SIG // BQUHAwMwHQYDVR0OBBYEFPIboTWxEw1PmVpZS+AzTDwo
// SIG // oxFOMEUGA1UdEQQ+MDykOjA4MR4wHAYDVQQLExVNaWNy
// SIG // b3NvZnQgQ29ycG9yYXRpb24xFjAUBgNVBAUTDTIzMDAx
// SIG // Mis1MDI5MjMwHwYDVR0jBBgwFoAUSG5k5VAF04KqFzc3
// SIG // IrVtqMp1ApUwVAYDVR0fBE0wSzBJoEegRYZDaHR0cDov
// SIG // L3d3dy5taWNyb3NvZnQuY29tL3BraW9wcy9jcmwvTWlj
// SIG // Q29kU2lnUENBMjAxMV8yMDExLTA3LTA4LmNybDBhBggr
// SIG // BgEFBQcBAQRVMFMwUQYIKwYBBQUHMAKGRWh0dHA6Ly93
// SIG // d3cubWljcm9zb2Z0LmNvbS9wa2lvcHMvY2VydHMvTWlj
// SIG // Q29kU2lnUENBMjAxMV8yMDExLTA3LTA4LmNydDAMBgNV
// SIG // HRMBAf8EAjAAMA0GCSqGSIb3DQEBCwUAA4ICAQCI5g/S
// SIG // KUFb3wdUHob6Qhnu0Hk0JCkO4925gzI8EqhS+K4umnvS
// SIG // BU3acsJ+bJprUiMimA59/5x7WhJ9F9TQYy+aD9AYwMtb
// SIG // KsQ/rst+QflfML+Rq8YTAyT/JdkIy7R/1IJUkyIS6srf
// SIG // G1AKlX8n6YeAjjEb8MI07wobQp1F1wArgl2B1mpTqHND
// SIG // lNqBjfpjySCScWjUHNbIwbDGxiFr93JoEh5AhJqzL+8m
// SIG // onaXj7elfsjzIpPnl8NyH2eXjTojYC9a2c4EiX0571Ko
// SIG // mhENF3RtR25A7/X7+gk6upuE8tyMy4sBkl2MUSF08U+E
// SIG // 2LOVcR8trhYxV1lUi9CdgEU2CxODspdcFwxdT1+G8YNc
// SIG // gzHyjx3BNSI4nOZcdSnStUpGhCXbaOIXfvtOSfQX/UwJ
// SIG // oruhCugvTnub0Wna6CQiturglCOMyIy/6hu5rMFvqk9A
// SIG // ltIJ0fSR5FwljW6PHHDJNbCWrZkaEgIn24M2mG1M/Ppb
// SIG // /iF8uRhbgJi5zWxo2nAdyDBqWvpWxYIoee/3yIWpquVY
// SIG // cYGhJp/1I1sq/nD4gBVrk1SKX7Do2xAMMO+cFETTNSJq
// SIG // fTSSsntTtuBLKRB5mw5qglHKuzapDiiBuD1Zt4QwxA/1
// SIG // kKcyQ5L7uBayG78kxlVNNbyrIOFH3HYmdH0Pv1dIX/Mq
// SIG // 7avQpAfIiLpOWwcbjzCCB3owggVioAMCAQICCmEOkNIA
// SIG // AAAAAAMwDQYJKoZIhvcNAQELBQAwgYgxCzAJBgNVBAYT
// SIG // AlVTMRMwEQYDVQQIEwpXYXNoaW5ndG9uMRAwDgYDVQQH
// SIG // EwdSZWRtb25kMR4wHAYDVQQKExVNaWNyb3NvZnQgQ29y
// SIG // cG9yYXRpb24xMjAwBgNVBAMTKU1pY3Jvc29mdCBSb290
// SIG // IENlcnRpZmljYXRlIEF1dGhvcml0eSAyMDExMB4XDTEx
// SIG // MDcwODIwNTkwOVoXDTI2MDcwODIxMDkwOVowfjELMAkG
// SIG // A1UEBhMCVVMxEzARBgNVBAgTCldhc2hpbmd0b24xEDAO
// SIG // BgNVBAcTB1JlZG1vbmQxHjAcBgNVBAoTFU1pY3Jvc29m
// SIG // dCBDb3Jwb3JhdGlvbjEoMCYGA1UEAxMfTWljcm9zb2Z0
// SIG // IENvZGUgU2lnbmluZyBQQ0EgMjAxMTCCAiIwDQYJKoZI
// SIG // hvcNAQEBBQADggIPADCCAgoCggIBAKvw+nIQHC6t2G6q
// SIG // ghBNNLrytlghn0IbKmvpWlCquAY4GgRJun/DDB7dN2vG
// SIG // EtgL8DjCmQawyDnVARQxQtOJDXlkh36UYCRsr55JnOlo
// SIG // XtLfm1OyCizDr9mpK656Ca/XllnKYBoF6WZ26DJSJhIv
// SIG // 56sIUM+zRLdd2MQuA3WraPPLbfM6XKEW9Ea64DhkrG5k
// SIG // NXimoGMPLdNAk/jj3gcN1Vx5pUkp5w2+oBN3vpQ97/vj
// SIG // K1oQH01WKKJ6cuASOrdJXtjt7UORg9l7snuGG9k+sYxd
// SIG // 6IlPhBryoS9Z5JA7La4zWMW3Pv4y07MDPbGyr5I4ftKd
// SIG // gCz1TlaRITUlwzluZH9TupwPrRkjhMv0ugOGjfdf8NBS
// SIG // v4yUh7zAIXQlXxgotswnKDglmDlKNs98sZKuHCOnqWbs
// SIG // YR9q4ShJnV+I4iVd0yFLPlLEtVc/JAPw0XpbL9Uj43Bd
// SIG // D1FGd7P4AOG8rAKCX9vAFbO9G9RVS+c5oQ/pI0m8GLhE
// SIG // fEXkwcNyeuBy5yTfv0aZxe/CHFfbg43sTUkwp6uO3+xb
// SIG // n6/83bBm4sGXgXvt1u1L50kppxMopqd9Z4DmimJ4X7Iv
// SIG // hNdXnFy/dygo8e1twyiPLI9AN0/B4YVEicQJTMXUpUMv
// SIG // dJX3bvh4IFgsE11glZo+TzOE2rCIF96eTvSWsLxGoGyY
// SIG // 0uDWiIwLAgMBAAGjggHtMIIB6TAQBgkrBgEEAYI3FQEE
// SIG // AwIBADAdBgNVHQ4EFgQUSG5k5VAF04KqFzc3IrVtqMp1
// SIG // ApUwGQYJKwYBBAGCNxQCBAweCgBTAHUAYgBDAEEwCwYD
// SIG // VR0PBAQDAgGGMA8GA1UdEwEB/wQFMAMBAf8wHwYDVR0j
// SIG // BBgwFoAUci06AjGQQ7kUBU7h6qfHMdEjiTQwWgYDVR0f
// SIG // BFMwUTBPoE2gS4ZJaHR0cDovL2NybC5taWNyb3NvZnQu
// SIG // Y29tL3BraS9jcmwvcHJvZHVjdHMvTWljUm9vQ2VyQXV0
// SIG // MjAxMV8yMDExXzAzXzIyLmNybDBeBggrBgEFBQcBAQRS
// SIG // MFAwTgYIKwYBBQUHMAKGQmh0dHA6Ly93d3cubWljcm9z
// SIG // b2Z0LmNvbS9wa2kvY2VydHMvTWljUm9vQ2VyQXV0MjAx
// SIG // MV8yMDExXzAzXzIyLmNydDCBnwYDVR0gBIGXMIGUMIGR
// SIG // BgkrBgEEAYI3LgMwgYMwPwYIKwYBBQUHAgEWM2h0dHA6
// SIG // Ly93d3cubWljcm9zb2Z0LmNvbS9wa2lvcHMvZG9jcy9w
// SIG // cmltYXJ5Y3BzLmh0bTBABggrBgEFBQcCAjA0HjIgHQBM
// SIG // AGUAZwBhAGwAXwBwAG8AbABpAGMAeQBfAHMAdABhAHQA
// SIG // ZQBtAGUAbgB0AC4gHTANBgkqhkiG9w0BAQsFAAOCAgEA
// SIG // Z/KGpZjgVHkaLtPYdGcimwuWEeFjkplCln3SeQyQwWVf
// SIG // Liw++MNy0W2D/r4/6ArKO79HqaPzadtjvyI1pZddZYSQ
// SIG // fYtGUFXYDJJ80hpLHPM8QotS0LD9a+M+By4pm+Y9G6XU
// SIG // tR13lDni6WTJRD14eiPzE32mkHSDjfTLJgJGKsKKELuk
// SIG // qQUMm+1o+mgulaAqPyprWEljHwlpblqYluSD9MCP80Yr
// SIG // 3vw70L01724lruWvJ+3Q3fMOr5kol5hNDj0L8giJ1h/D
// SIG // Mhji8MUtzluetEk5CsYKwsatruWy2dsViFFFWDgycSca
// SIG // f7H0J/jeLDogaZiyWYlobm+nt3TDQAUGpgEqKD6CPxNN
// SIG // ZgvAs0314Y9/HG8VfUWnduVAKmWjw11SYobDHWM2l4bf
// SIG // 2vP48hahmifhzaWX0O5dY0HjWwechz4GdwbRBrF1HxS+
// SIG // YWG18NzGGwS+30HHDiju3mUv7Jf2oVyW2ADWoUa9WfOX
// SIG // pQlLSBCZgB/QACnFsZulP0V3HjXG0qKin3p6IvpIlR+r
// SIG // +0cjgPWe+L9rt0uX4ut1eBrs6jeZeRhL/9azI2h15q/6
// SIG // /IvrC4DqaTuv/DDtBEyO3991bWORPdGdVk5Pv4BXIqF4
// SIG // ETIheu9BCrE/+6jMpF3BoYibV3FWTkhFwELJm3ZbCoBI
// SIG // a/15n8G9bW1qyVJzEw16UM0xghnvMIIZ6wIBATCBlTB+
// SIG // MQswCQYDVQQGEwJVUzETMBEGA1UECBMKV2FzaGluZ3Rv
// SIG // bjEQMA4GA1UEBxMHUmVkbW9uZDEeMBwGA1UEChMVTWlj
// SIG // cm9zb2Z0IENvcnBvcmF0aW9uMSgwJgYDVQQDEx9NaWNy
// SIG // b3NvZnQgQ29kZSBTaWduaW5nIFBDQSAyMDExAhMzAAAE
// SIG // BGx0Bv9XKydyAAAAAAQEMA0GCWCGSAFlAwQCAQUAoIGQ
// SIG // MBkGCSqGSIb3DQEJAzEMBgorBgEEAYI3AgEEMC8GCSqG
// SIG // SIb3DQEJBDEiBCDr1wNw2MM47ZRhRDpnX7rA+jtg+JGw
// SIG // 1PlYhBNW/lC/fjBCBgorBgEEAYI3AgEMMTQwMqAUgBIA
// SIG // TQBpAGMAcgBvAHMAbwBmAHShGoAYaHR0cDovL3d3dy5t
// SIG // aWNyb3NvZnQuY29tMA0GCSqGSIb3DQEBAQUABIIBAGyH
// SIG // 0pIbkwfewf0ADztbXVwaz6gtmrdzg0T6OVz2SC9blO+W
// SIG // BMYiZ9CmjLBX2/l173jCM5k38v8O5RPNQGD6gqM3PUiJ
// SIG // w20fiaSh4bGqRlNsf1/pQVo+EOT46JYa0Zxs45mcv4XS
// SIG // IsZoBHHi3/hogG9MGnt/zuIkILi5x3GKf/oXE12+zIxH
// SIG // It5oCDRXy+cvK1PEr8Pj2vgaDn12pC0/JHj3S4z4oryo
// SIG // xppSQAa9CeMKCPM6BjP/+gF5e9iJmklIn1pNboCvu6xQ
// SIG // F0g4z+gRjz1xH+avMRKDvkIKL1unyozyXvmuEmUEN2lW
// SIG // LJ/F2zCDzbAqlmmcjhH0d/6UxA5YXaehgheXMIIXkwYK
// SIG // KwYBBAGCNwMDATGCF4Mwghd/BgkqhkiG9w0BBwKgghdw
// SIG // MIIXbAIBAzEPMA0GCWCGSAFlAwQCAQUAMIIBUgYLKoZI
// SIG // hvcNAQkQAQSgggFBBIIBPTCCATkCAQEGCisGAQQBhFkK
// SIG // AwEwMTANBglghkgBZQMEAgEFAAQgwvtzSQxX+C7Nq6Ri
// SIG // 4dgDjonm0gzH3QoF32jU3QMICigCBmfb/ZAchxgTMjAy
// SIG // NTAzMjIxODU3MjUuOTU5WjAEgAIB9KCB0aSBzjCByzEL
// SIG // MAkGA1UEBhMCVVMxEzARBgNVBAgTCldhc2hpbmd0b24x
// SIG // EDAOBgNVBAcTB1JlZG1vbmQxHjAcBgNVBAoTFU1pY3Jv
// SIG // c29mdCBDb3Jwb3JhdGlvbjElMCMGA1UECxMcTWljcm9z
// SIG // b2Z0IEFtZXJpY2EgT3BlcmF0aW9uczEnMCUGA1UECxMe
// SIG // blNoaWVsZCBUU1MgRVNOOkE0MDAtMDVFMC1EOTQ3MSUw
// SIG // IwYDVQQDExxNaWNyb3NvZnQgVGltZS1TdGFtcCBTZXJ2
// SIG // aWNloIIR7TCCByAwggUIoAMCAQICEzMAAAICeVB0IRR9
// SIG // uKEAAQAAAgIwDQYJKoZIhvcNAQELBQAwfDELMAkGA1UE
// SIG // BhMCVVMxEzARBgNVBAgTCldhc2hpbmd0b24xEDAOBgNV
// SIG // BAcTB1JlZG1vbmQxHjAcBgNVBAoTFU1pY3Jvc29mdCBD
// SIG // b3Jwb3JhdGlvbjEmMCQGA1UEAxMdTWljcm9zb2Z0IFRp
// SIG // bWUtU3RhbXAgUENBIDIwMTAwHhcNMjUwMTMwMTk0MjQ0
// SIG // WhcNMjYwNDIyMTk0MjQ0WjCByzELMAkGA1UEBhMCVVMx
// SIG // EzARBgNVBAgTCldhc2hpbmd0b24xEDAOBgNVBAcTB1Jl
// SIG // ZG1vbmQxHjAcBgNVBAoTFU1pY3Jvc29mdCBDb3Jwb3Jh
// SIG // dGlvbjElMCMGA1UECxMcTWljcm9zb2Z0IEFtZXJpY2Eg
// SIG // T3BlcmF0aW9uczEnMCUGA1UECxMeblNoaWVsZCBUU1Mg
// SIG // RVNOOkE0MDAtMDVFMC1EOTQ3MSUwIwYDVQQDExxNaWNy
// SIG // b3NvZnQgVGltZS1TdGFtcCBTZXJ2aWNlMIICIjANBgkq
// SIG // hkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAt3kqenLnFBjp
// SIG // HD4OLyliiXxEHrIStmQbGFNbQ1r0Lui/ZafnZ6q2oyHT
// SIG // Xh9Rzd6M94ohqCVrjdh1TWZHDrd/GlhnmzNIFFDrT47i
// SIG // 4bjuXeu2KULBwSQFoXL3vzFXaED49Z44gI0ojqy/MRWq
// SIG // xSyOOkR/DXg4QD13CaVp+wCMwsiI2Tmidg1gPukMDc8K
// SIG // owYCKX9YVhcKh7zxHnctJ6LV27Vn0/bwki/bHQyuivxx
// SIG // /R7GmOcC5lFAe0n7ixqNTlhJujCchto4saovTckaMqXR
// SIG // fHUco1sSkZdiccL23rZQ04qOul5YkznJKtkYDPmaHGRG
// SIG // +hKDnbXdFyody88dvQIR8ZZPuniMGr5R2Lji2QyqHTzl
// SIG // Teo9SCfW66JWOpmW6EOdTqnuZxDOYf1iV9vBi2YqBJCT
// SIG // fKjnuT+T9mMfR6Dqi7oF9NKgs8auAQ5vMR/ORysbygju
// SIG // SopKKWkRhrUJV4w8rrDFpax3Mkreeg4S+HXFZ5+3Rby+
// SIG // dM70JRWTIVaHoVkkJJFrlJQgqiDq03u0W5p23SaLB/u5
// SIG // Qvp+d4JysuDqGc7lHqswp0gdSTVzypyaIz9w3uccLKYu
// SIG // bVL0BTX5Xxk7I2YEAIAwXYPwztExoC0Qyr2UAmeaiLl6
// SIG // UEcoN+8nOdXvec/FNpsrFNF50qVnooB6pMjgLQ33CKau
// SIG // Rr+x1fnWtkcCAwEAAaOCAUkwggFFMB0GA1UdDgQWBBTa
// SIG // Brm1D4z9n/In5CCr8Mta5Uh02TAfBgNVHSMEGDAWgBSf
// SIG // pxVdAF5iXYP05dJlpxtTNRnpcjBfBgNVHR8EWDBWMFSg
// SIG // UqBQhk5odHRwOi8vd3d3Lm1pY3Jvc29mdC5jb20vcGtp
// SIG // b3BzL2NybC9NaWNyb3NvZnQlMjBUaW1lLVN0YW1wJTIw
// SIG // UENBJTIwMjAxMCgxKS5jcmwwbAYIKwYBBQUHAQEEYDBe
// SIG // MFwGCCsGAQUFBzAChlBodHRwOi8vd3d3Lm1pY3Jvc29m
// SIG // dC5jb20vcGtpb3BzL2NlcnRzL01pY3Jvc29mdCUyMFRp
// SIG // bWUtU3RhbXAlMjBQQ0ElMjAyMDEwKDEpLmNydDAMBgNV
// SIG // HRMBAf8EAjAAMBYGA1UdJQEB/wQMMAoGCCsGAQUFBwMI
// SIG // MA4GA1UdDwEB/wQEAwIHgDANBgkqhkiG9w0BAQsFAAOC
// SIG // AgEAg/N2hUFMTd+x5DqCQzNZmhxWVVBnKk0HD5zg+lKG
// SIG // ETJgyr9Bmmx5RPNgGICz7lZbpJ+x7STxds9I504AH0TJ
// SIG // 9uiRSzxuzv12yituYawTyd9JQbsIwE1befFANQVqO5bJ
// SIG // p8q7q/+ofABc618q17Zb80GKmkWGPZNFBWORjPp/WGhB
// SIG // Ctg9uvHvmvhw5lnvrWC9h/vTuENTEC2oPnIjcC5I//kJ
// SIG // caV4lqLvSrwD9LSJPnx/Bd8MOVTk4vWmffqj47M8N9R+
// SIG // J3bYrwWWh+bOW6CZh9iW7TLn9su4UnSXRNFFtgdBRGTy
// SIG // yJnppSobJSTVahDu0T4Je3PNULlUjufH36Zm8LUsYWKx
// SIG // Et1bD4JV5/Tgxew6pjzBvxsrAeKP0JKTVKvsEu2zkUzc
// SIG // 6hzLR/qK3dmEpmvtW8lga/4syCoIDgnRM2mQ38ptdhjO
// SIG // muEviMugFCKe/yiKQJn1n163DCu1exAc8aHs5C0RBFiO
// SIG // F7T8KRAZ7TmtaAx92f/nUcbMS9L4Mmu4zX6zu6Is0wJZ
// SIG // /9mQWAfYqFHqG4+QBi+OZtpnCkpOxxOc1EXlZCC6WCgU
// SIG // Ofl//IxTtf6Wcqs0HiNf6Cf0S6InNUoni13xE/RFmSAY
// SIG // 2TGfOOpg26dcpyvVGzYgo0sJkxedPWJ/TOO1ULMbL9aJ
// SIG // ULuda1VR5EjZvq06y8Ctbb4b9JkwggdxMIIFWaADAgEC
// SIG // AhMzAAAAFcXna54Cm0mZAAAAAAAVMA0GCSqGSIb3DQEB
// SIG // CwUAMIGIMQswCQYDVQQGEwJVUzETMBEGA1UECBMKV2Fz
// SIG // aGluZ3RvbjEQMA4GA1UEBxMHUmVkbW9uZDEeMBwGA1UE
// SIG // ChMVTWljcm9zb2Z0IENvcnBvcmF0aW9uMTIwMAYDVQQD
// SIG // EylNaWNyb3NvZnQgUm9vdCBDZXJ0aWZpY2F0ZSBBdXRo
// SIG // b3JpdHkgMjAxMDAeFw0yMTA5MzAxODIyMjVaFw0zMDA5
// SIG // MzAxODMyMjVaMHwxCzAJBgNVBAYTAlVTMRMwEQYDVQQI
// SIG // EwpXYXNoaW5ndG9uMRAwDgYDVQQHEwdSZWRtb25kMR4w
// SIG // HAYDVQQKExVNaWNyb3NvZnQgQ29ycG9yYXRpb24xJjAk
// SIG // BgNVBAMTHU1pY3Jvc29mdCBUaW1lLVN0YW1wIFBDQSAy
// SIG // MDEwMIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKC
// SIG // AgEA5OGmTOe0ciELeaLL1yR5vQ7VgtP97pwHB9KpbE51
// SIG // yMo1V/YBf2xK4OK9uT4XYDP/XE/HZveVU3Fa4n5KWv64
// SIG // NmeFRiMMtY0Tz3cywBAY6GB9alKDRLemjkZrBxTzxXb1
// SIG // hlDcwUTIcVxRMTegCjhuje3XD9gmU3w5YQJ6xKr9cmmv
// SIG // Haus9ja+NSZk2pg7uhp7M62AW36MEBydUv626GIl3GoP
// SIG // z130/o5Tz9bshVZN7928jaTjkY+yOSxRnOlwaQ3KNi1w
// SIG // jjHINSi947SHJMPgyY9+tVSP3PoFVZhtaDuaRr3tpK56
// SIG // KTesy+uDRedGbsoy1cCGMFxPLOJiss254o2I5JasAUq7
// SIG // vnGpF1tnYN74kpEeHT39IM9zfUGaRnXNxF803RKJ1v2l
// SIG // IH1+/NmeRd+2ci/bfV+AutuqfjbsNkz2K26oElHovwUD
// SIG // o9Fzpk03dJQcNIIP8BDyt0cY7afomXw/TNuvXsLz1dhz
// SIG // PUNOwTM5TI4CvEJoLhDqhFFG4tG9ahhaYQFzymeiXtco
// SIG // dgLiMxhy16cg8ML6EgrXY28MyTZki1ugpoMhXV8wdJGU
// SIG // lNi5UPkLiWHzNgY1GIRH29wb0f2y1BzFa/ZcUlFdEtsl
// SIG // uq9QBXpsxREdcu+N+VLEhReTwDwV2xo3xwgVGD94q0W2
// SIG // 9R6HXtqPnhZyacaue7e3PmriLq0CAwEAAaOCAd0wggHZ
// SIG // MBIGCSsGAQQBgjcVAQQFAgMBAAEwIwYJKwYBBAGCNxUC
// SIG // BBYEFCqnUv5kxJq+gpE8RjUpzxD/LwTuMB0GA1UdDgQW
// SIG // BBSfpxVdAF5iXYP05dJlpxtTNRnpcjBcBgNVHSAEVTBT
// SIG // MFEGDCsGAQQBgjdMg30BATBBMD8GCCsGAQUFBwIBFjNo
// SIG // dHRwOi8vd3d3Lm1pY3Jvc29mdC5jb20vcGtpb3BzL0Rv
// SIG // Y3MvUmVwb3NpdG9yeS5odG0wEwYDVR0lBAwwCgYIKwYB
// SIG // BQUHAwgwGQYJKwYBBAGCNxQCBAweCgBTAHUAYgBDAEEw
// SIG // CwYDVR0PBAQDAgGGMA8GA1UdEwEB/wQFMAMBAf8wHwYD
// SIG // VR0jBBgwFoAU1fZWy4/oolxiaNE9lJBb186aGMQwVgYD
// SIG // VR0fBE8wTTBLoEmgR4ZFaHR0cDovL2NybC5taWNyb3Nv
// SIG // ZnQuY29tL3BraS9jcmwvcHJvZHVjdHMvTWljUm9vQ2Vy
// SIG // QXV0XzIwMTAtMDYtMjMuY3JsMFoGCCsGAQUFBwEBBE4w
// SIG // TDBKBggrBgEFBQcwAoY+aHR0cDovL3d3dy5taWNyb3Nv
// SIG // ZnQuY29tL3BraS9jZXJ0cy9NaWNSb29DZXJBdXRfMjAx
// SIG // MC0wNi0yMy5jcnQwDQYJKoZIhvcNAQELBQADggIBAJ1V
// SIG // ffwqreEsH2cBMSRb4Z5yS/ypb+pcFLY+TkdkeLEGk5c9
// SIG // MTO1OdfCcTY/2mRsfNB1OW27DzHkwo/7bNGhlBgi7ulm
// SIG // ZzpTTd2YurYeeNg2LpypglYAA7AFvonoaeC6Ce5732pv
// SIG // vinLbtg/SHUB2RjebYIM9W0jVOR4U3UkV7ndn/OOPcbz
// SIG // aN9l9qRWqveVtihVJ9AkvUCgvxm2EhIRXT0n4ECWOKz3
// SIG // +SmJw7wXsFSFQrP8DJ6LGYnn8AtqgcKBGUIZUnWKNsId
// SIG // w2FzLixre24/LAl4FOmRsqlb30mjdAy87JGA0j3mSj5m
// SIG // O0+7hvoyGtmW9I/2kQH2zsZ0/fZMcm8Qq3UwxTSwethQ
// SIG // /gpY3UA8x1RtnWN0SCyxTkctwRQEcb9k+SS+c23Kjgm9
// SIG // swFXSVRk2XPXfx5bRAGOWhmRaw2fpCjcZxkoJLo4S5pu
// SIG // +yFUa2pFEUep8beuyOiJXk+d0tBMdrVXVAmxaQFEfnyh
// SIG // YWxz/gq77EFmPWn9y8FBSX5+k77L+DvktxW/tM4+pTFR
// SIG // hLy/AsGConsXHRWJjXD+57XQKBqJC4822rpM+Zv/Cuk0
// SIG // +CQ1ZyvgDbjmjJnW4SLq8CdCPSWU5nR0W2rRnj7tfqAx
// SIG // M328y+l7vzhwRNGQ8cirOoo6CGJ/2XBjU02N7oJtpQUQ
// SIG // wXEGahC0HVUzWLOhcGbyoYIDUDCCAjgCAQEwgfmhgdGk
// SIG // gc4wgcsxCzAJBgNVBAYTAlVTMRMwEQYDVQQIEwpXYXNo
// SIG // aW5ndG9uMRAwDgYDVQQHEwdSZWRtb25kMR4wHAYDVQQK
// SIG // ExVNaWNyb3NvZnQgQ29ycG9yYXRpb24xJTAjBgNVBAsT
// SIG // HE1pY3Jvc29mdCBBbWVyaWNhIE9wZXJhdGlvbnMxJzAl
// SIG // BgNVBAsTHm5TaGllbGQgVFNTIEVTTjpBNDAwLTA1RTAt
// SIG // RDk0NzElMCMGA1UEAxMcTWljcm9zb2Z0IFRpbWUtU3Rh
// SIG // bXAgU2VydmljZaIjCgEBMAcGBSsOAwIaAxUASYlIaQlg
// SIG // P91/42ciMtMnukScC86ggYMwgYCkfjB8MQswCQYDVQQG
// SIG // EwJVUzETMBEGA1UECBMKV2FzaGluZ3RvbjEQMA4GA1UE
// SIG // BxMHUmVkbW9uZDEeMBwGA1UEChMVTWljcm9zb2Z0IENv
// SIG // cnBvcmF0aW9uMSYwJAYDVQQDEx1NaWNyb3NvZnQgVGlt
// SIG // ZS1TdGFtcCBQQ0EgMjAxMDANBgkqhkiG9w0BAQsFAAIF
// SIG // AOuJHtMwIhgPMjAyNTAzMjIxMTM0NDNaGA8yMDI1MDMy
// SIG // MzExMzQ0M1owdzA9BgorBgEEAYRZCgQBMS8wLTAKAgUA
// SIG // 64ke0wIBADAKAgEAAgIUagIB/zAHAgEAAgISLzAKAgUA
// SIG // 64pwUwIBADA2BgorBgEEAYRZCgQCMSgwJjAMBgorBgEE
// SIG // AYRZCgMCoAowCAIBAAIDB6EgoQowCAIBAAIDAYagMA0G
// SIG // CSqGSIb3DQEBCwUAA4IBAQBSEEzKlpCo5OV06lcKN2Vc
// SIG // qw2ZxEM7JN9ywannJBAmFLZiduw/MmwQogB6Dg6inFSK
// SIG // poZhSRgrO7BKkFj2AyPFk0vugE+mY+mw+bfQ5+39xJkW
// SIG // kBc/pK3pZFksLN+5pTufdsz21NnoH7RPn0CcXbFl8TfN
// SIG // wMQ4Ck5djUBo2RKh5fR9QAK1KhxDoG+RAKOsVgNC/r1R
// SIG // rpiaJvcGkdu9iVgXtYD5aGF2E5vlT5Z+HhWMRY5CIis5
// SIG // Als8np4RSLJA80dYbFdXdCpyCGWnOczudm1z87EQMiMr
// SIG // Aj/sV7VILX8PfiWxfDykB6cPbz4GB7UrGOqUHbcAQ6FR
// SIG // S2SZJH3qFrKcMYIEDTCCBAkCAQEwgZMwfDELMAkGA1UE
// SIG // BhMCVVMxEzARBgNVBAgTCldhc2hpbmd0b24xEDAOBgNV
// SIG // BAcTB1JlZG1vbmQxHjAcBgNVBAoTFU1pY3Jvc29mdCBD
// SIG // b3Jwb3JhdGlvbjEmMCQGA1UEAxMdTWljcm9zb2Z0IFRp
// SIG // bWUtU3RhbXAgUENBIDIwMTACEzMAAAICeVB0IRR9uKEA
// SIG // AQAAAgIwDQYJYIZIAWUDBAIBBQCgggFKMBoGCSqGSIb3
// SIG // DQEJAzENBgsqhkiG9w0BCRABBDAvBgkqhkiG9w0BCQQx
// SIG // IgQgyjXe+gkg7b2JKw4tbAup5PqS+VYWB7hpZtm5PQGe
// SIG // 6ZIwgfoGCyqGSIb3DQEJEAIvMYHqMIHnMIHkMIG9BCDz
// SIG // jeoBGAeWy81y1rlJi/GXfMVwLKl5LHnRcqJXzJRf7DCB
// SIG // mDCBgKR+MHwxCzAJBgNVBAYTAlVTMRMwEQYDVQQIEwpX
// SIG // YXNoaW5ndG9uMRAwDgYDVQQHEwdSZWRtb25kMR4wHAYD
// SIG // VQQKExVNaWNyb3NvZnQgQ29ycG9yYXRpb24xJjAkBgNV
// SIG // BAMTHU1pY3Jvc29mdCBUaW1lLVN0YW1wIFBDQSAyMDEw
// SIG // AhMzAAACAnlQdCEUfbihAAEAAAICMCIEIP5LuCb1Gxxo
// SIG // qQwtOYkivCF7xpNSXY6hBVo7Y/emHSZBMA0GCSqGSIb3
// SIG // DQEBCwUABIICAJ6AK+J7K24WRSaHzgesmWRvVlNw4qN7
// SIG // bi34KScB+Bdo3iTmM9bhq38uQAQ5VXr2oZmlrbcIDpvP
// SIG // uHFpkvu/Dt7AkH1dpZTcnyWajK5vNS5pKXKl8c6o/EX1
// SIG // rL9EMbikq6nYhWnuWbcCR4wB9+mWjPUki+SDZWvFZqkM
// SIG // wbaiSHI2B9dKGJ9FIpitC9rIrKvTiO7OGSEhGxnSVm8H
// SIG // xXt/n4CYy5OzZh6bVNJn2J76VGpGbrRWg1LEV0OttcHd
// SIG // YUJiLY5Z+mTBi58JGRVsb2H70lVky4S8AUPtVv6d44Ya
// SIG // kO6fcs+e2zvZX1qdElKnn7uN/NPdhL/f4RxeayUPIX2B
// SIG // 0I7VpqYij7yiqfX24lPl5gCUNY152q+sfDu2SQNUD8MA
// SIG // hFwieR2wLhzY8MxD38xkcjnp7hJjO/ehulvcRY+QsafE
// SIG // FvrFags2RjjtfZxb7cpwSMY/VoRYLJ0No+GhFPjKm5uL
// SIG // oMCiO0AAfp8DOdcokxhxxHfp/WgYDSU4v8TspHErESYs
// SIG // 308HgUQxf1nO8iTm3Wo+9ebHCra3h79kTwXgbE7PZXdR
// SIG // VdudAUZbJAPqYT5XLPV0IFanTbV3t0gTVzV370b9sck/
// SIG // /OFOSiVKjDVGRCsHVyJaOrlY7HFn9fIEI1zAjkvSL+hi
// SIG // 76Gq1TjZHv9NUUJEkKZvXwbOLhife6Dj5/VH
// SIG // End signature block

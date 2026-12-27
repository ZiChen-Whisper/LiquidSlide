# Building LiquidSlide

Only the Mac version is maintained. The [1.1.0 release](https://github.com/ZiChen-Whisper/LiquidSlide/releases/tag/v1.1.0) includes the Mac ZIP and its own checksum alongside the original Windows installer and `SHA256SUMS.txt`. GitHub’s automatic source archives follow the original Windows tag. Use the [Mac build 195 source snapshot](https://github.com/ZiChen-Whisper/LiquidSlide/tree/50ff7ceea52f9847ec45fc35c273a0bc11918537) for the Mac code.

## Mac

Start with the default branch. Use macOS 26 or later, a Swift toolchain with the macOS 26 SDK or newer, and Node.js 22.12 or later.

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run package:mac
(cd release-output && shasum -a 256 -c LiquidSlide-Mac-1.1.0.zip.sha256)
```

The packaging script builds the web assets and a universal SwiftUI studio for Apple silicon and Intel. It validates the preview background, binds the example presentation to the installed manifest and writes the ZIP and checksum to `release-output/`. See [the Mac guide](MAC.md#installation-and-use-in-english) for installation and permissions.

A local build uses ad hoc signing. For a notarized distribution, set `LIQUIDSLIDE_SIGN_IDENTITY` to a Developer ID Application identity and `LIQUIDSLIDE_NOTARY_PROFILE` to a configured notarytool keychain profile before packaging. Keep signing files and credentials outside the repository. Preserve the Windows installer, its checksum and the original tag. Use a separate `.zip.sha256` file for each Mac package.

### Rebuild the PowerPoint ribbon after editing VBA

The package uses the checked-in `macos/native/LiquidSlideNative.ppam`. To update it, import `LiquidSlideNative.bas` and `RibbonCommands.bas` from `macos/native/` into a blank PowerPoint macro-enabled presentation and save it as a local `.pptm`. From the repository root, run the following with Python 3.9 or later.

```sh
python3 macos/build-native.py /path/to/blank-with-modules.pptm
npm run package:mac
```

Review document authors and embedded machine-specific paths before sharing Office files. Check the ribbon, window selection, preview and application on a disposable copy of a presentation.

## Windows archive

Use the [v1.1.0 source tree](https://github.com/ZiChen-Whisper/LiquidSlide/tree/v1.1.0) for the Windows build and its [original setup instructions](https://github.com/ZiChen-Whisper/LiquidSlide/blob/v1.1.0/README.en.md). The installer includes the [COM activation fix](com-activation-0x80070002.md) for paths containing spaces. The archived source was cleaned up after the installer was built, so a new build may have a different checksum.

For local builds on Windows, install the .NET Framework 4.8 targeting pack, .NET SDK, Office .NET support, Node.js and Inno Setup. Run `npm ci` first, then run the installer script from PowerShell.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/build-installer.ps1
```

An optional `-CompilerPath` selects ISCC.exe. Current development uses `windowsVersion` in `package.json` to keep the Windows version independent of Mac releases. Windows 1.1.0 requires 64-bit desktop PowerPoint on Windows x64, .NET Framework 4.8, WebView2 Evergreen and WebGPU support. Its unsigned installer registers the add-in for the current user. Save presentations and close PowerPoint before installation or removal.

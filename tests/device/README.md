# Device fixture

An Expo app (iOS only) that renders the fixture icons (`scripts/fixture.ts`: the comparison sheet's icons, seed
and sizes, default settings) as generated React Native components, per style: the style's name, then a light band
(`#fff`, ink `#1c1c1c`) and a dark band (`#17181b`, ink `#ececec`), each icon at 16, 24 and 48. Compare it with
`bun scripts/style-sheet.ts --styles <same styles>`.

Bundle id `com.kuindji.penicons.fixture`, display name "Pen Icons fixture". A Release build embeds the JS bundle,
so no Metro server is needed. `node_modules/`, `ios/` and `icons/` are git-ignored.

Commands that worked (from the repository root unless noted):

```sh
# the icons for the styles to check, in display order
bun scripts/device-fixture.ts --styles pen

# once: install, generate the native project, install pods
cd tests/device
bun install
CI=1 npx expo prebuild --platform ios --no-install
(cd ios && pod install)            # about 10 minutes the first time

# build for the iPhone 15 Pro (Release, owner's team), then install
cd ios
xcodebuild -workspace PenIconsfixture.xcworkspace -scheme PenIconsfixture -configuration Release \
    -destination "id=00008130-001E1D611ABA001C" -derivedDataPath build/dd \
    DEVELOPMENT_TEAM=9SX8S58CA8 -allowProvisioningUpdates build
xcrun devicectl device install app --device 00008130-001E1D611ABA001C \
    build/dd/Build/Products/Release-iphoneos/PenIconsfixture.app

# drive it (device muted); open by bundle id, never by name
export AGENT_DEVICE_IOS_TEAM_ID=9SX8S58CA8
agent-device open com.kuindji.penicons.fixture --platform ios --udid 00008130-001E1D611ABA001C --session fixture
agent-device screenshot fixture.png --session fixture
agent-device gesture pan 200 760 0 -560 500 --session fixture   # scroll down (swipe takes no duration since 0.21)
agent-device close --session fixture
```

When the phone is unavailable, use a simulator instead (no team needed; `simctl` screenshots, `agent-device` to scroll):

```sh
xcrun simctl boot <sim udid>
cd tests/device/ios
xcodebuild -workspace PenIconsfixture.xcworkspace -scheme PenIconsfixture -configuration Release \
    -destination "id=<sim udid>" -derivedDataPath build/sim build
xcrun simctl install <sim udid> build/sim/Build/Products/Release-iphonesimulator/PenIconsfixture.app
agent-device open com.kuindji.penicons.fixture --platform ios --udid <sim udid> --session fixture
xcrun simctl io <sim udid> screenshot fixture.png
agent-device gesture pan 220 800 0 -600 1500 --session fixture   # slow pan: scrolls about one screen without flinging
xcrun simctl shutdown <sim udid>; rm -rf build/sim                # the build is about 2 GB
```

After changing the icons (`device-fixture.ts`) rebuild with `xcodebuild` and install again; `prebuild` and
`pod install` are needed only once, or after changing `package.json` or `app.json`.

# Changelog

All notable changes to this project are recorded here, and versions follow
[Semantic Versioning](https://semver.org/).

## 1.0.1

- Updated the bridge to keep retrying when the MQTT broker refuses it
- Changed repeated MQTT connection errors to log once, with the reason
- Removed the password from the invalid MQTT broker URL error
- Added `mqtt://` to an MQTT broker URL without a scheme
- Updated the settings to ignore spaces around the addresses
- Fixed removed equipment staying in Home Assistant after a broker outage
- Fixed state being published for removed equipment
- Fixed the schedule import replacing an automation it could not check
- Updated the firmware notification to retry until it is delivered
- Updated the schedules notification to clear when no schedule is enabled
- Upgraded `@rygine/omnilogic-local-sdk` to `1.0.1`

## 1.0.0

- Upgraded `@rygine/omnilogic-local-sdk` to `1.0.0`
- Upgraded `mqtt` to `5.18.0`

## 0.0.3

- Upgraded `@rygine/omnilogic-local-sdk` to `0.0.8`
- Updated the bridge to refuse firmware older than R0502000, with a notification
- Added an info log of the controller's firmware version
- Updated diagnostics to redact the MQTT broker URL

## 0.0.2

- Changed the add-on to require the controller address before it starts
- Added info logs for the MQTT broker connection and the published devices

## 0.0.1

Initial release.

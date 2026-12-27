# Changelog

All notable changes to this project are recorded here, and versions follow
[Semantic Versioning](https://semver.org/).

## 1.2.0-beta.3

- Fixed a slider sending several commands during one drag
- Changed a light's color and a thermostat's temperature to send one command
  after the last change
- Changed a failed slider, color, or temperature command to be logged without an
  error in the Home app
- Fixed a tile moving back to its old value before the new one was sent
- Changed a light's brightness slider to turn the light off at 0%
- Changed a chlorinator's slider to turn it off at 0% and on above 0%
- Added notes to the settings page that a slider at 0% turns its equipment off

After you update, a slider may still stop short of its maximum. The Home app may
still use the slider's old range, and it may update on its own. If it does not,
remove the accessory from the Homebridge cache, then restart Homebridge. The
accessory loses its room, scenes, and automations in the Home app.

## 1.2.0-beta.2

- Changed sliders to send one command after a drag
- Fixed a pump fan's tile slider stopping short of the maximum speed

## 1.2.0-beta

- Added a fan for auxiliary pumps with more than one speed

## 1.1.0

- Added a choice to show 0°F on a thermostat or water temperature sensor while
  the pump is off
- Changed the thermostat to show as inactive while the heater is off
- Upgraded `@rygine/omnilogic-local-sdk` to `1.0.1`
- Fixed a heater's off timer being canceled while the heater was still on
- Fixed a heater turning on when it was turned off right after being turned on
- Fixed a pump staying off when it was turned on right after being turned off
- Fixed the saved water temperatures being lost when the controller's host
  changes
- Fixed the settings page discarding an open form when another button is clicked

## 1.0.0

- Upgraded `@rygine/omnilogic-local-sdk` to `1.0.0`
- Upgraded `@homebridge/plugin-ui-utils` to `2.3.1`
- Changed minimum Node.js version to 22.12.0

## 0.0.5

- Upgraded `@rygine/omnilogic-local-sdk` to `0.0.8`
- Added check to require firmware R0502000 or newer
- Updated Discover to show error messages

## 0.0.4

- Captured and added logs for every error from a HomeKit set
- Updated startup check to keep accessories when the config is invalid
- Added a log line when no controller is configured

## 0.0.3

- Changed a single-speed filter pump to a Switch only, at its maximum speed
- Changed a dual-speed filter pump to snap to Low 50% and High 100%
- Changed the settings page to explain a Fan's slider with the pump's presets or
  range
- Upgraded `@rygine/omnilogic-local-sdk` to `0.0.7`

## 0.0.2

- Removed the auxiliary pump Fan accessory
- Removed the superchlorinate switch
- Changed the "Light, one color" label to "Light (one color)"
- Changed a dropped accessory to leave HomeKit once the controller answers
- Changed heater timers to survive a change of host
- Changed the settings page to flag a duplicate id
- Upgraded `@rygine/omnilogic-local-sdk` to `0.0.4`

## 0.0.1

Initial release.

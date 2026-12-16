# vape-buddy

![The vape-buddy critter taking a hit of grape, then a double hit of watermelon with rainbow smoke](media/vape-buddy.gif)

A Claude Code mod: a little blue pixel buddy sits above your prompt and hits its vape every time you send a prompt or Claude runs a tool. A nicotine meter fills as it goes and wears off when things go quiet.

## Install

Paste this into Claude Code:

```
Install the vape-buddy mod for me: run `claude plugin install vape-buddy --marketplace BoredHF/vape-buddy`, then tell me to start a new Claude Code session so it shows up.
```

Or type this at the Claude Code prompt yourself:

```
/plugin install vape-buddy --marketplace BoredHF/vape-buddy
```

Answer `y` to add the marketplace, then press Enter to pick the user scope. It is active right away.

From a shell (active in the next session you start):

```
claude plugin install vape-buddy --marketplace BoredHF/vape-buddy
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `BoredHF/vape-buddy`, then Add plugin.

## Use

| Command | What it does |
| --- | --- |
| `/vape <flavor>` or `/vape f <flavor>` | switch flavor: mango ice, blue razz, grape, watermelon, mint ice, cotton candy, strawberry kiwi, tobacco, pineapple |
| `/vape color <color>` or `/vape c <color>` | device color: red, orange, yellow, gold, green, lime, mint, teal, blue, purple, pink, white, silver, grey, black, brown, or a `#hex` |
| `/vape smoke <color>` or `/vape s <color>` | smoke color, or `rainbow` (`r`) |
| `/vape hit` | take a hit |
| `/vape reset` | nicotine meter back to 0 |
| `/vape off` / `/vape on` | put the vape away / bring it back |
| `/vape` | show the current setup and this list |

A new flavor brings its own device and smoke colors, so set colors after picking the flavor.

The pixel critter draws in the terminal; other surfaces show the meter only.

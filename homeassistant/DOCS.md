# Bigcal

A wall calendar you can zoom, from the whole year down to the hour. It runs on your Home Assistant and every screen at home shows the same board.

## Set up

1. On the **Configuration** tab, set a **passcode** and save.
2. Start the app. Turn on **Start on boot** if it is off.
3. Open **Calendar** in the sidebar, or `http://homeassistant.local:8377` on any device at home. If that name does not work, use your Home Assistant's IP address.

## Who can see and edit

- **From the sidebar:** anyone signed in to Home Assistant can edit. This also works away from home if you have remote access.
- **From the home network address:** anyone on your network can look, guests included. To edit, choose **View only** and enter the passcode, once per device.
- **Private layers** only reach devices that can edit. They never appear on wall screens or e-ink images. *Bills* starts private. Titles of frames are visible to everyone.

The home network address is not encrypted, so the passcode crosses your Wi-Fi in the clear. Pick one you use nowhere else, and do not forward port 8377 on your router.

Changing the passcode locks every device again. To lock one device, choose **Up to date**, then **Remove** beside its name.

## Wall screens

Open one of these on a tablet or monitor. They follow today's date, update by themselves and have no controls:

- `http://homeassistant.local:8377/kiosk?view=month`
- `view=year` and `view=week` also work
- Add `&theme=dark` or `&theme=eink`, `&week=sunday`, or `&tz=Europe/Lisbon`

Set the screen's own sleep timer to never. Browsers do not let a page on an unencrypted address keep the screen on.

## TRMNL and other e-ink screens

Point TRMNL's **Alias** plugin at `http://<your Home Assistant's IP address>:8377/snapshot/month.png`. The TRMNL must be on the same network.

- `year.png` and `week.png` also work
- `?bits=2` gives four greys, for TRMNL firmware 1.6 or newer
- `?device=x` gives the larger TRMNL X size

## On a Mac, iPhone or iPad

In Safari, open the calendar and choose **File → Add to Dock** on a Mac, or **Share → Add to Home Screen** on an iPhone or iPad. The app keeps its own data, so enter the passcode in it once.

## Network

The app uses ports 8377 and 8378 on your Home Assistant, and they cannot be changed. Port 8378 is only for the sidebar.

## Backups

Everything is in the app's data folder, which Home Assistant's backups include. The app stops for a few seconds while a backup runs.

## If something is wrong

- **"This calendar is only available on the home network":** you are using an unusual host name or coming from outside. Use the IP address.
- **Offline:** the board keeps working and sends your changes when the app is back.

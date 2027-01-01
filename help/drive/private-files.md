---
order: 9
---

# Private files

Lock files of any kind with a password, so that not even your account's host can open them. This is in alpha, so [turn on Private files in Settings](../start/settings.md#turn-on-beta-and-alpha-features) first.

> [!WARNING]
> Nobody can reset or recover the password, us included. If you lose it, the files can't ever be opened. Keep it in a password manager, or keep another copy of the files.

## Upload private files

1. Press **Upload private files** on All files, or open a folder first.
2. Drop files or a whole folder there, or choose them from your device.
3. Choose a password of at least 8 characters, and type it again. Longer is safer, such as a few words that don't belong together.
4. Pick an encryption method, or leave it as it is.
5. Press **Upload**.

Everything you upload together gets the same password. Each file can be up to 100 MB, and your account's host may limit how many you upload in a day.

![The Upload private files window, with a password and an encryption method](../images/drive-private-light.png)

## Encryption methods

Both are strong, and you won't need to remember which you chose.

| Method | Choose it if |
| --- | --- |
| **AES-256-GCM** | You have no preference. It's the most widely used, and usually faster |
| **XChaCha20-Poly1305** | You'd rather not use AES |

## Open a private file

Press the file, type its password and press **Unlock and download**. The password is asked for every time.

You can move, tag, rename and delete private files like other files. You can't see them here without downloading them, share them, or change their password yet. To change a password, download the file, upload it again with a new one, and delete the old one.

## What's hidden and what isn't

Your files are encrypted in your browser before they're uploaded, and your password never leaves it. A file's **name, size, folder and tags** aren't encrypted, so whoever hosts your account can see those. If a name gives something away, rename the file before or after you upload it.

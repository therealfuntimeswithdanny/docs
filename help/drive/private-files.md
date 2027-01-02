---
order: 11
---

# Private files

Lock files of any kind with a password, so that not even your account's host can open them. This is in alpha, so [turn on Private files in Settings](../start/settings.md#turn-on-beta-and-alpha-features) first.

> [!WARNING]
> Nobody can reset or recover the password, us included. If you lose it, the files can't ever be opened. Keep it in a password manager, or keep another copy of the files.

## Upload private files

1. Press **Upload** on All files and pick **Private files**, or open a folder first.
2. Drop files or a whole folder there, or choose them from your device.
3. Choose a password of at least 8 characters, and type it again. Longer is safer, such as a few words that don't belong together.
4. Pick an encryption method, or leave it as it is.
5. Press **Upload**.

Everything you upload together gets the same password. Each file can be up to 100 MB, and your account's host may limit how many you upload in a day.

![The Upload private files window, with a password and an encryption method](../images/drive-private-light.png)

## Encrypt files you already have

Press the lock button on a document, spreadsheet, presentation or image, and choose a password. Close the file anywhere else it's open first. Its version history and pictures are encrypted with it.

To encrypt everything in a folder, press the lock button on the folder. All its files, and those in folders inside it, get the same password. Files you add later aren't encrypted, so press it again for those.

Some files can't be encrypted, because other people have to be able to read them: forms, files you share with people or with a link, and a spreadsheet that collects a form's responses.

## Encryption methods

Both are strong, and you won't need to remember which you chose.

| Method | Choose it if |
| --- | --- |
| **AES-256-GCM** | You have no preference. It's the most widely used, and usually faster |
| **XChaCha20-Poly1305** | You'd rather not use AES |

## Open a private file

Press the file and type its password. The password is asked for every time.

- **A file you uploaded** is downloaded to your device.
- **A document, spreadsheet or presentation** goes back to how it was, without encryption, so you can open and edit it. Encrypt it again when you're done.
- **An image** can be downloaded, or go back among your images with **Remove encryption**.

You can move, tag, rename and delete private files like other files. You can't share them, unlock a whole folder at once, or change a password yet. To change one, unlock or download the file and encrypt it again.

## What's hidden and what isn't

Your files are encrypted in your browser before they're uploaded, and your password never leaves it. A file's **name, size, folder and tags** aren't encrypted, so whoever hosts your account can see those. If a name gives something away, rename the file.

A file that was in AT Drive before you encrypted it was readable to your account's host until then, and the host may still have older copies, such as backups.

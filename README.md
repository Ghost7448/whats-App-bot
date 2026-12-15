# WhatsApp Sound Sticker Bot

A Railway-ready WhatsApp linked-device bot. Reply to a video with `.ستيكر` and it attempts to send a native animated sound sticker using the video's own audio.

## Requirements

- Node.js 20+
- FFmpeg (included in the Docker image)
- WhatsApp account to link as a companion device

## Deploy to Railway

1. Create a new GitHub repository and upload all project files.
2. In Railway, create a project and deploy the repository.
3. Railway detects the `Dockerfile` and builds the image with FFmpeg.
4. No Railway Volume is required. The WhatsApp session is stored in the container's temporary filesystem at `/tmp/whatsapp-auth`.
5. Add these variables if you want to customize them:
   - `AUTH_DIR=/tmp/whatsapp-auth`
   - `COMMAND=.ستيكر`
   - `MAX_VIDEO_MB=20`
   - `STICKER_PACK=Sound Stickers`
   - `STICKER_PUBLISHER=Kareem`
6. Open the deployment logs. Scan the QR code from WhatsApp > Linked Devices > Link a device.
7. After the connection is open, send a video in a chat, reply to that video with `.ستيكر`.

## Important

- This uses an unofficial WhatsApp Web protocol library and an experimental sound-sticker message format. WhatsApp updates can break it, and availability/playback can vary by recipient device/account.
- The video is downloaded to temporary server storage for processing and deleted after the attempt. Do not use this bot with private videos unless you trust the server and understand that processing occurs there.
- Without a Railway Volume, the WhatsApp session can be lost when Railway replaces or rebuilds the container. If that happens, scan a new QR code. Never publish or share the session files.
- The initial version has a 20 MB incoming-video limit. Keep clips short; WhatsApp sound-sticker compatibility and media-size limits can vary.
- This is a starter project. Test with a non-sensitive clip and your own devices before using it in groups.

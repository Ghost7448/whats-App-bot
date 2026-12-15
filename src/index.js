import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
  normalizeMessageContent,
  getContentType,
  proto
} from "@whiskeysockets/baileys";

import {
  installSoundStickerCodec,
  sendSoundSticker
} from "wa-sound-sticker";

import qrcode from "qrcode-terminal";
import pino from "pino";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

const logger = pino({ level: process.env.LOG_LEVEL || "info" });
const AUTH_DIR = process.env.AUTH_DIR || "/tmp/whatsapp-auth";
const COMMAND = (process.env.COMMAND || ".ستيكر").trim();
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB || 20);
const STICKER_PACK = process.env.STICKER_PACK || "Sound Stickers";
const STICKER_PUBLISHER = process.env.STICKER_PUBLISHER || "Kareem";
const PAIRING_NUMBER = (process.env.PAIRING_NUMBER || "").replace(/\\D/g, "");
let pairingRequested = false;

await fs.mkdir(AUTH_DIR, { recursive: true });
installSoundStickerCodec(proto);

let isStarting = false;

async function startBot() {
  if (isStarting) return;
  isStarting = true;

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    logger,
    browser: ["Sound Sticker Bot", "Chrome", "1.0.0"],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && !state.creds.registered && PAIRING_NUMBER && !pairingRequested) {
      pairingRequested = true;
      try {
        const code = await sock.requestPairingCode(PAIRING_NUMBER);
        console.log("\\n");
        console.log("========== WHATSAPP PAIRING CODE ==========");
        console.log(code);
        console.log("===========================================");
        console.log("انسخ السطر اللي فيه الكود فقط، ثم أدخله في واتساب.");
      } catch (error) {
        pairingRequested = false;
        console.error("تعذر إنشاء كود الربط:", error);
      }
    } else if (qr && !PAIRING_NUMBER) {
      console.log("\\nافتح واتساب > الأجهزة المرتبطة > ربط جهاز، وامسح QR التالي:\\n");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      isStarting = false;
      console.log("✅ Sound Sticker Bot connected.");
    }

    if (connection === "close") {
      isStarting = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        console.error("❌ تم تسجيل خروج الجهاز. امسح جلسة الربط من Railway ثم أعد النشر.");
        return;
      }
      console.log("Connection closed. Reconnecting...");
      setTimeout(() => startBot().catch(console.error), 5000);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      try {
        await handleMessage(sock, msg);
      } catch (error) {
        console.error("Message handler error:", error);
      }
    }
  });
}

function unwrapMessage(message) {
  let current = message;
  for (let i = 0; i < 5 && current; i++) {
    current = normalizeMessageContent(current) || current;
    if (current.ephemeralMessage?.message) current = current.ephemeralMessage.message;
    else if (current.viewOnceMessage?.message) current = current.viewOnceMessage.message;
    else if (current.viewOnceMessageV2?.message) current = current.viewOnceMessageV2.message;
    else if (current.documentWithCaptionMessage?.message) current = current.documentWithCaptionMessage.message;
    else break;
  }
  return current;
}

async function handleMessage(sock, msg) {
  if (!msg.message || msg.key?.remoteJid === "status@broadcast") return;

  const message = unwrapMessage(msg.message);
  const body =
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    "";

  if (body.trim().toLowerCase() !== COMMAND.toLowerCase()) return;

  const contextInfo =
    message?.extendedTextMessage?.contextInfo ||
    message?.imageMessage?.contextInfo ||
    message?.videoMessage?.contextInfo;

  const quotedRaw = contextInfo?.quotedMessage;
  if (!quotedRaw) {
    await sock.sendMessage(msg.key.remoteJid, {
      text: `اعمل Reply على فيديو واكتب ${COMMAND} عشان أحوله لستيكر صوتي 🔊`
    }, { quoted: msg });
    return;
  }

  const quoted = unwrapMessage(quotedRaw);
  let video = quoted?.videoMessage || null;
  if (!video && quoted?.documentMessage?.mimetype?.startsWith("video/")) {
    video = quoted.documentMessage;
  }

  if (!video) {
    await sock.sendMessage(msg.key.remoteJid, {
      text: "❌ الرسالة اللي عملتلها Reply مش فيديو."
    }, { quoted: msg });
    return;
  }

  const quotedKey = {
    remoteJid: msg.key.remoteJid,
    id: contextInfo.stanzaId,
    participant: contextInfo.participant,
    fromMe: false
  };

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "sound-sticker-"));
  const inputPath = path.join(workDir, "input-video.mp4");

  try {
    const buffer = await downloadMediaMessage(
      { key: quotedKey, message: quotedRaw },
      "buffer",
      {},
      { logger, reuploadRequest: sock.updateMediaMessage }
    );

    if (!buffer?.length) throw new Error("تعذر تنزيل الفيديو.");
    if (buffer.length > MAX_VIDEO_MB * 1024 * 1024) {
      throw new Error(`حجم الفيديو أكبر من الحد المسموح (${MAX_VIDEO_MB}MB).`);
    }

    await fs.writeFile(inputPath, buffer);
    await sock.sendMessage(msg.key.remoteJid, {
      text: "⏳ جاري تحويل الفيديو لستيكر صوتي..."
    }, { quoted: msg });

    await sendSoundSticker(sock, msg.key.remoteJid, {
      filePath: inputPath,
      useVideoAudio: true,
      fit: "cover",
      packName: STICKER_PACK,
      publisher: STICKER_PUBLISHER,
      emojis: ["🔊"]
    });

    console.log(`Sound sticker sent in ${msg.key.remoteJid}`);
  } catch (error) {
    console.error("Sticker conversion failed:", error);
    await sock.sendMessage(msg.key.remoteJid, {
      text: `❌ مقدرتش أحوّل الفيديو لستيكر صوتي.\\n${error.message || "حصل خطأ غير معروف."}`
    }, { quoted: msg });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

startBot().catch((error) => {
  console.error("Fatal startup error:", error);
  process.exit(1);
});

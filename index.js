require('dotenv').config();
const express = require("express");
const line = require("@line/bot-sdk");
const qrcode = require("qrcode");
const crypto = require("crypto");
const { Firestore } = require("@google-cloud/firestore");
const { Storage } = require("@google-cloud/storage");

// Firestore と Storage の初期化
const db = new Firestore();
const storage = new Storage();

const line_config = {
  channelAccessToken: process.env.LINE_ACCESS_TOKEN,
  channelSecret: process.env.LINE_CHANNEL_SECRET,
};

const bucketName = "line-qrcode";
const client = new line.Client(line_config);

// LINE イベント処理
async function handleEvent(event) {
  if (event.type !== "message" || event.message.type !== "text") return null;

  const userMessage = event.message.text.trim();
  const snapshot = await db.collection("visitor").where("name", "==", userMessage).get();

  if (snapshot.empty) {
    return client.replyMessage(event.replyToken, {
      type: "text",
      text: `${userMessage} さんは見つかりませんでした。`,
    });
  }

  const userDoc = snapshot.docs[0];
  const uuid = userDoc.id;

  const qrBuffer = await qrcode.toBuffer(uuid);
  const fileName = `qrcode_${uuid}.png`;
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(fileName);

  await file.save(qrBuffer, { contentType: "image/png", resumable: false });
  await file.makePublic();

  const publicUrl = `https://storage.googleapis.com/${bucketName}/${fileName}`;
  const message = {
    type: "image",
    originalContentUrl: publicUrl,
    previewImageUrl: publicUrl,
  };

  return client.replyMessage(event.replyToken, message);
}

const app = express();

// Cloud Run 向けに生の body を受け取る
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const signature = req.get("x-line-signature");

    // HMAC 計算 (Buffer を渡す)
    const hash = crypto
      .createHmac("sha256", line_config.channelSecret)
      .update(req.body)
      .digest("base64");

    if (signature !== hash) {
      console.error("署名検証に失敗しました");
      return res.status(403).send("Invalid signature");
    }

    // JSON 解析して events を取得
    const events = JSON.parse(req.body.toString("utf8")).events;
    if (!events || events.length === 0) {
      return res.status(200).send("No events");
    }

    await Promise.all(events.map(handleEvent));
    res.status(200).send("OK");
  } catch (err) {
    console.error("Webhook error:", err);
    res.status(500).send("Internal Server Error");
  }
});

// 動作確認
app.get("/", (req, res) => res.send("Hello LINE BOT!"));

// テストAPI
app.post("/test", express.json(), async (req, res) => {
  const { name } = req.body;
  const snapshot = await db.collection("visitor").where("name", "==", name).get();

  if (snapshot.empty) return res.json({ message: "empty" });

  const userDoc = snapshot.docs[0];
  const uuid = userDoc.id;

  const qrBuffer = await qrcode.toBuffer(uuid);
  const fileName = `qrcode_${uuid}.png`;
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(fileName);

  await file.save(qrBuffer, { contentType: "image/png", resumable: false });
  await file.makePublic();

  const publicUrl = `https://storage.googleapis.com/${bucketName}/${fileName}`;
  res.json({ uuid, publicUrl });
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`ポート${PORT}番でExpressサーバーを実行中…`));

# ベースイメージ
FROM node:22-alpine

# 作業ディレクトリ
WORKDIR /app

# 依存関係コピー
COPY package*.json ./

# 依存関係インストール
RUN npm install

# アプリコードをコピー
COPY . .

# ポートを指定（Cloud Run が使用）
ENV PORT=8080
EXPOSE 8080

# 起動コマンド
CMD ["node", "index.js"]

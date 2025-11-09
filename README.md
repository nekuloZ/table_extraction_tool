# DocuScan OCR Proxy (Tencent ExtractDocMulti)

This small proxy accepts base64-encoded images from the front-end and calls Tencent Cloud's ExtractDocMulti API, returning a normalized JSON for the front-end to consume.

Environment variables (PowerShell example):

```powershell
$env:TENCENT_SECRET_ID = "your_secret_id"
$env:TENCENT_SECRET_KEY = "your_secret_key"
$env:TENCENT_REGION = "ap-guangzhou"
node server.js
```

Install dependencies:

```powershell
npm install
```

Run:

```powershell
npm start
```

In the front-end `code.html` set the Backend to `http://localhost:3000` and Save. Then upload an image or PDF.

Notes:

- Adjust `server.js` if the ExtractDocMulti method lives under a different client in the Tencent Node SDK. The code shows the intended request/response flow.
- For production, add authentication, rate limits, input validation and logging.

## Front-end integration details

Your `code.html` already calls `post('/ocr/base64', body)` and expects a response with `Response.WordList` and optional `Response.Tables`.

1. Start the proxy (PowerShell):

```powershell
$env:TENCENT_SECRET_ID = "your_secret_id"
$env:TENCENT_SECRET_KEY = "your_secret_key"
$env:TENCENT_REGION = "ap-guangzhou"
npm install
npm start
```

2. Open `code.html` in a browser (file:// or via local static server). In the Backend input enter `http://localhost:3000` and click Save.

3. Upload an image or PDF. The front-end will send { imageBase64 } to `/ocr/base64` and the proxy will forward to Tencent ExtractDocMulti, returning normalized JSON.

## Deploy to Vercel

### 方式 A：通过 GitHub 自动部署

#### 步骤 1: 初始化 Git 仓库并推送到 GitHub

```powershell
# 1. 初始化 Git 仓库
git init

# 2. 添加所有文件
git add .

# 3. 提交代码
git commit -m "Initial commit: OCR proxy with Vercel support"

# 4. 在 GitHub 上创建新仓库（通过网页或 GitHub CLI）
#    访问 https://github.com/new 创建新仓库，例如命名为 table_extraction_tool

# 5. 添加远程仓库并推送（替换 YOUR_USERNAME 和 REPO_NAME）
git remote add origin https://github.com/YOUR_USERNAME/REPO_NAME.git
git branch -M main
git push -u origin main
```

#### 步骤 2: 在 Vercel 中连接 GitHub 仓库

1. 访问 [Vercel](https://vercel.com) 并登录（如果没有账号，使用 GitHub 账号登录）
2. 点击 **"Add New..."** → **"Project"**
3. 在 **"Import Git Repository"** 中，选择你的 GitHub 仓库
4. 如果看不到仓库，点击 **"Adjust GitHub App Permissions"** 授权 Vercel 访问你的仓库

#### 步骤 3: 配置项目设置

在 Vercel 项目配置页面：

- **Framework Preset**: 选择 "Other" 或保持默认（Vercel 会自动检测）
- **Root Directory**: 保持默认（`.`）
- **Build Command**: 留空（不需要构建）
- **Output Directory**: 留空
- **Install Command**: `npm install`（默认）

#### 步骤 4: 配置环境变量

在项目设置页面的 **"Environment Variables"** 部分，添加以下变量：

- `TENCENT_SECRET_ID` = 你的腾讯云 Secret ID
- `TENCENT_SECRET_KEY` = 你的腾讯云 Secret Key
- `TENCENT_REGION` = `ap-guangzhou`（可选，默认值）

点击 **"Add"** 添加每个变量。

#### 步骤 5: 部署

1. 点击 **"Deploy"** 按钮
2. 等待部署完成（通常 1-2 分钟）
3. 部署成功后，Vercel 会提供一个 URL，例如：`https://your-project.vercel.app`

#### 步骤 6: 使用部署的应用

1. 访问部署后的 URL（例如：`https://your-project.vercel.app`）
2. 在页面的 **"Backend"** 输入框中，输入你的 Vercel 部署 URL（例如：`https://your-project.vercel.app`）
3. 点击 **"Save"**
4. 现在可以上传图片或 PDF 进行 OCR 识别

### 后续更新

每次你推送代码到 GitHub 的 `main` 分支，Vercel 会自动重新部署：

```powershell
git add .
git commit -m "Update code"
git push
```

## Troubleshooting

- If you see the SDK method error about `ExtractDocMulti method not found`, check the exact Tencent SDK module and version. You might need to use a different service client or call the API via a raw HTTPS signature flow.
- For high-quality table extraction, consider using Tencent's dedicated table/document AI products or post-process bounding boxes returned by the provider.
- **Vercel 部署问题**：
  - 确保环境变量已正确配置
  - 检查 Vercel 部署日志中的错误信息
  - 免费版函数执行时间限制为 10 秒，处理大文件时可能需要升级到 Pro 版

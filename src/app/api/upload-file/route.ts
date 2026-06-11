import { NextRequest, NextResponse } from "next/server";
import { FetchClient, Config, HeaderUtils } from "coze-coding-dev-sdk";
import fs from "fs";
import path from "path";

const ALLOWED_TYPES = [
  "text/plain",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const ALLOWED_EXTENSIONS = [".txt", ".pdf", ".doc", ".docx"];

export async function POST(request: NextRequest) {
  let tempFilePath: string | null = null;

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "请上传文件" }, { status: 400 });
    }

    // Validate file type
    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json(
        { error: `不支持的文件格式 ${ext}，支持：${ALLOWED_EXTENSIONS.join(", ")}` },
        { status: 400 }
      );
    }

    // Save file to temp directory
    const tempDir = "/tmp/uploads";
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // For .txt files, just read the text directly
    if (ext === ".txt") {
      const content = buffer.toString("utf-8");
      return NextResponse.json({
        filename: file.name,
        content,
        title: file.name.replace(/\.[^/.]+$/, ""),
      });
    }

    // For PDF/Office files, use FetchClient with data URI
    tempFilePath = path.join(tempDir, `${Date.now()}-${file.name}`);
    fs.writeFileSync(tempFilePath, buffer);

    const base64Data = buffer.toString("base64");
    const mimeType = ext === ".pdf" ? "application/pdf" : 
                     ext === ".doc" ? "application/msword" :
                     "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const dataUri = `data:${mimeType};base64,${base64Data}`;

    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const config = new Config();
    const client = new FetchClient(config, customHeaders);

    const response = await client.fetch(dataUri);

    if (response.status_code !== 0) {
      return NextResponse.json(
        { error: response.status_message || "无法解析文件内容" },
        { status: 400 }
      );
    }

    const textContent = response.content
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("\n");

    if (!textContent || textContent.trim().length === 0) {
      return NextResponse.json(
        { error: "未能从文件中提取到有效的文本内容" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      filename: file.name,
      content: textContent,
      title: response.title || file.name.replace(/\.[^/.]+$/, ""),
    });
  } catch (error) {
    console.error("Upload file error:", error);
    return NextResponse.json({ error: "处理文件时出错" }, { status: 500 });
  } finally {
    // Clean up temp file
    if (tempFilePath && fs.existsSync(tempFilePath)) {
      try {
        fs.unlinkSync(tempFilePath);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}
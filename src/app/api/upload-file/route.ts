import { NextRequest, NextResponse } from "next/server";
import { FetchClient, Config, HeaderUtils } from "coze-coding-dev-sdk";
import fs from "fs";
import path from "path";
import { execFile } from "child_process";

const ALLOWED_EXTENSIONS = [".txt", ".pdf", ".doc", ".docx"];

async function extractPdfText(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "node",
      [
        path.join(process.cwd(), "scripts", "extract-pdf.mjs"),
        filePath,
      ],
      {
        timeout: 30000,
        maxBuffer: 10 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr || error.message));
          return;
        }
        resolve(stdout.trim());
      }
    );
  });
}

export async function POST(request: NextRequest) {
  let savedPublicPath: string | null = null;
  const publicDir = path.join(process.cwd(), "public", "uploads");

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "请上传文件" }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json(
        { error: `不支持的文件格式 ${ext}，支持：${ALLOWED_EXTENSIONS.join(", ")}` },
        { status: 400 }
      );
    }

    if (!fs.existsSync(publicDir)) {
      fs.mkdirSync(publicDir, { recursive: true });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // For .txt files, read directly
    if (ext === ".txt") {
      const content = buffer.toString("utf-8");
      return NextResponse.json({
        filename: file.name,
        content,
        title: file.name.replace(/\.[^/.]+$/, ""),
      });
    }

    // For PDF: use child process to extract text (bypasses webpack bundling)
    if (ext === ".pdf") {
      const tempDir = "/tmp/uploads";
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      const tempFile = path.join(tempDir, `${Date.now()}-${file.name}`);
      fs.writeFileSync(tempFile, buffer);

      try {
        const textContent = await extractPdfText(tempFile);
        if (textContent.length > 0) {
          return NextResponse.json({
            filename: file.name,
            content: textContent,
            title: file.name.replace(/\.[^/.]+$/, ""),
          });
        }
      } finally {
        // Clean up temp file
        if (fs.existsSync(tempFile)) {
          try {
            fs.unlinkSync(tempFile);
          } catch { /* ignore */ }
        }
      }

      return NextResponse.json(
        { error: "未能从 PDF 文件中提取到文字内容，请确认文件包含文字" },
        { status: 400 }
      );
    }

    // For DOC/DOCX: try FetchClient via public URL
    const uniqueName = `${Date.now()}-${file.name}`;
    savedPublicPath = path.join(publicDir, uniqueName);
    fs.writeFileSync(savedPublicPath, buffer);

    const publicDomain = process.env.COZE_PROJECT_DOMAIN_DEFAULT || "";
    if (publicDomain) {
      try {
        const fileUrl = `${publicDomain}/uploads/${encodeURIComponent(uniqueName)}`;
        const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
        const config = new Config();
        const client = new FetchClient(config, customHeaders);

        const response = await client.fetch(fileUrl);

        if (response.status_code === 0) {
          const textContent = response.content
            .filter((item) => item.type === "text")
            .map((item) => item.text)
            .join("\n");

          if (textContent && textContent.trim().length > 0) {
            return NextResponse.json({
              filename: file.name,
              content: textContent,
              title: response.title || file.name.replace(/\.[^/.]+$/, ""),
            });
          }
        }
      } catch {
        // Fall through
      }
    }

    return NextResponse.json(
      {
        error:
          "无法解析该文件内容。请确认文件未损坏且包含文字内容。提示：您也可以将文件内容直接复制粘贴到「粘贴文本」模式中。",
      },
      { status: 400 }
    );
  } catch (error) {
    console.error("Upload file error:", error);
    const message = error instanceof Error ? error.message : "处理文件时出错";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    if (savedPublicPath && fs.existsSync(savedPublicPath)) {
      try {
        fs.unlinkSync(savedPublicPath);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}
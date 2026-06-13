import { NextRequest, NextResponse } from "next/server";

const ALLOWED_EXTENSIONS = [".txt", ".pdf", ".doc", ".docx"];

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "请上传文件" }, { status: 400 });
    }

    const ext = file.name.toLowerCase().slice(file.name.lastIndexOf("."));
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json(
        { error: `不支持的文件格式 ${ext}，支持：${ALLOWED_EXTENSIONS.join(", ")}` },
        { status: 400 }
      );
    }

    // For .txt files, read directly (frontend also handles this, but provide API fallback)
    if (ext === ".txt") {
      const content = await file.text();
      return NextResponse.json({
        filename: file.name,
        content,
        title: file.name.replace(/\.[^/.]+$/, ""),
      });
    }

    // For PDF/DOC/DOCX files in production environment, show helpful message
    // These file types need backend parsing which requires Node.js runtime (not available in Edge)
    return NextResponse.json(
      {
        error: "暂不支持直接解析 PDF/Word 文件。请将文件内容复制粘贴到「粘贴文本」模式中，或将文件另存为 .txt 格式后上传。",
      },
      { status: 400 }
    );
  } catch (error) {
    console.error("Upload file error:", error);
    const message = error instanceof Error ? error.message : "处理文件时出错";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
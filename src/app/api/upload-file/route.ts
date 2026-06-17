import { NextRequest, NextResponse } from "next/server";
import { S3Storage, FetchClient, HeaderUtils } from "coze-coding-dev-sdk";

// 初始化对象存储
const storage = new S3Storage({
  endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
  accessKey: "",
  secretKey: "",
  bucketName: process.env.COZE_BUCKET_NAME,
  region: "cn-beijing",
});

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "请选择要上传的文件" }, { status: 400 });
    }

    const filename = file.name.toLowerCase();
    const ext = filename.split(".").pop() || "";

    // TXT 文件：前端直接处理，这里也支持后端读取
    if (ext === "txt") {
      const textContent = await file.text();
      const title = file.name.replace(/\.txt$/i, "");
      return NextResponse.json({
        filename: file.name,
        content: textContent,
        title,
      });
    }

    // PDF/Word 文件：上传到对象存储，再用 FetchClient 解析
    if (["pdf", "doc", "docx"].includes(ext)) {
      // 读取文件内容为 Uint8Array（兼容 Edge Runtime）
      // SDK 类型定义为 Buffer，但底层 AWS SDK 运行时也接受 Uint8Array
      const arrayBuffer = await file.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      // 上传到对象存储
      const contentType =
        ext === "pdf"
          ? "application/pdf"
          : ext === "doc"
          ? "application/msword"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

      const key = await storage.uploadFile({
        fileContent: uint8Array as unknown as Buffer,
        fileName: `uploads/${file.name}`,
        contentType,
      });

      // 生成签名 URL（有效期 10 分钟，足够解析）
      const signedUrl = await storage.generatePresignedUrl({
        key,
        expireTime: 600,
      });

      // 使用 FetchClient 解析文档
      const client = new FetchClient();
      const response = await client.fetch(signedUrl);

      if (response.status_code !== 0) {
        // 解析失败，提示用户
        return NextResponse.json(
          {
            error: "文档解析失败，请尝试将内容复制粘贴到「粘贴文本」模式中。",
          },
          { status: 400 }
        );
      }

      // 提取文本内容（从 content 数组中提取所有 text 类型的内容）
      const textContent = response.content
        ?.filter((item) => item.type === "text")
        .map((item) => item.text || "")
        .join("\n") || "";
      const title = file.name.replace(/\.(pdf|doc|docx)$/i, "");

      // 异步删除临时文件（不阻塞响应）
      storage.deleteFile({ fileKey: key }).catch(() => {});

      return NextResponse.json({
        filename: file.name,
        content: textContent,
        title,
      });
    }

    // 其他格式不支持
    return NextResponse.json(
      {
        error: "暂不支持该文件格式。请使用 TXT、PDF、DOC 或 DOCX 格式。",
      },
      { status: 400 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "文件处理失败";
    return NextResponse.json(
      {
        error: `文件处理出错：${message}。建议将内容复制粘贴到「粘贴文本」模式中。`,
      },
      { status: 500 }
    );
  }
}
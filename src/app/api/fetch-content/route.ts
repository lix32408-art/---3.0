import { NextRequest, NextResponse } from "next/server";
import { FetchClient, Config, HeaderUtils } from "coze-coding-dev-sdk";

export async function POST(request: NextRequest) {
  try {
    const { url } = await request.json();

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "请提供有效的链接地址" }, { status: 400 });
    }

    // Validate URL
    try {
      new URL(url);
    } catch {
      return NextResponse.json({ error: "链接格式不正确" }, { status: 400 });
    }

    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const config = new Config();
    const client = new FetchClient(config, customHeaders);

    const response = await client.fetch(url);

    if (response.status_code !== 0) {
      return NextResponse.json(
        { error: response.status_message || "无法获取该链接内容" },
        { status: 400 }
      );
    }

    // Extract text content from response
    const textContent = response.content
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("\n");

    if (!textContent || textContent.trim().length === 0) {
      return NextResponse.json(
        { error: "未能从该链接提取到有效的文本内容" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      title: response.title || "",
      content: textContent,
      url: response.url || url,
    });
  } catch (error) {
    console.error("Fetch content error:", error);
    return NextResponse.json({ error: "抓取内容时出错" }, { status: 500 });
  }
}
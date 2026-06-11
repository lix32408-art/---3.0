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
      return NextResponse.json({ error: "链接格式不正确，请检查链接是否完整" }, { status: 400 });
    }

    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const config = new Config();
    const client = new FetchClient(config, customHeaders);

    let response;
    try {
      response = await client.fetch(url);
    } catch (fetchError: unknown) {
      const msg = fetchError instanceof Error ? fetchError.message.toLowerCase() : "";
      // Map common error messages to friendly Chinese
      if (msg.includes("security") || msg.includes("invalid link")) {
        return NextResponse.json(
          { error: "该链接无法访问，可能是链接无效或触发了安全限制，请尝试其他链接" },
          { status: 400 }
        );
      }
      if (msg.includes("timeout") || msg.includes("timed out")) {
        return NextResponse.json(
          { error: "访问链接超时，请检查链接是否可访问，或稍后重试" },
          { status: 400 }
        );
      }
      if (msg.includes("not found") || msg.includes("404")) {
        return NextResponse.json(
          { error: "链接不存在（404），请确认链接地址是否正确" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: `无法获取该链接内容：${fetchError instanceof Error ? fetchError.message : "未知错误"}` },
        { status: 400 }
      );
    }

    if (response.status_code !== 0) {
      const statusMsg = response.status_message?.toLowerCase() || "";
      if (statusMsg.includes("security") || statusMsg.includes("invalid")) {
        return NextResponse.json(
          { error: "该链接无法访问，可能是链接无效或触发了安全限制，请尝试其他链接" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: response.status_message || "无法获取该链接内容，请检查链接是否有效" },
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
        { error: "未能从该链接提取到有效的文本内容，请确认链接指向的是文章或文档" },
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
    return NextResponse.json({ error: "服务器处理请求时出错" }, { status: 500 });
  }
}
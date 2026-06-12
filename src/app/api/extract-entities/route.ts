import { NextRequest } from "next/server";
import { LLMClient, Config, HeaderUtils } from "coze-coding-dev-sdk";

const SYSTEM_PROMPT = `你是一位专业的文化历史文献实体识别专家。请严格遵循以下标注规范，从给定文本中提取实体、关系和关键信息。

## 实体类别
| 实体类型 | 说明 |
| --- | --- |
| 人物 | 历史人物、作者、学者、官员、名人等 |
| 地点 | 古地名、现代地名、府、州、县、街巷、景观名称等 |
| 机构 | 宗族、书院、学堂、宗祠、寺庙、藏书楼及其他建筑设施 |
| 时间 | 朝代、年号、历史时期、日期等 |
| 文化 | 民俗文化、节庆文化、非遗项目、文学艺术、信仰文化、海丝文化等 |
| 事件 | 历史事件、祭祀活动、节庆活动、文化活动等 |
| 建筑 | 城楼、书院、祠堂、戏台、园林景观、桥梁等设施 |

## 关系类型
采用"主体 → 关系 → 客体"的形式标注。常见关系：
- 地点: 包含/属于, 位于
- 人物: 出生于, 活动于, 任职, 创建/修建, 参与, 信仰, 纪念
- 机构: 位于, 举办, 管理
- 事件: 发生于, 由, 纪念
- 建筑: 位于, 修建/创建, 纪念, 属于
- 文化: 发生于, 由, 纪念

## 关键信息
- 摘要：不超过50字，按文本逻辑段落分别提取核心内容，客观陈述，完整语句
- 语义标签：从以下标签中选择（可多选）：历史沿革、人物事迹、教育文化、建筑园林、文学艺术、戏曲民俗、宗族信仰、城市发展、文化景观、文化基因

## 标注原则
- 最小标注原则：仅标注具有完整意义的最小实体单元
- 完整标注原则：优先标注完整名称（如"宁波府"而非"宁波"）
- 唯一标注原则：同一实体保持统一标注方式
- 客观标注原则：仅依据文本内容标注，不进行主观推断

## 输出格式
请严格按照以下JSON格式输出，不要包含任何其他文字。
注意：关键信息(summaries)应按**文本的逻辑段落**分组，每个逻辑段落独立生成一条摘要和对应的语义标签。长文本中通常有多个自然段落或主题，请一一提取：

{
  "entities": [
    {"name": "实体名称", "type": "实体类型"}
  ],
  "relations": [
    {"subject": "主体", "relation": "关系", "object": "客体"}
  ],
  "summaries": [
    {"summary": "不超过50字的段落摘要", "tags": ["标签1", "标签2"]},
    {"summary": "第二段落的摘要", "tags": ["标签3"]}
  ]
}`;

export async function POST(request: NextRequest) {
  try {
    const { text } = await request.json();

    if (!text || typeof text !== "string" || text.trim().length === 0) {
      return new Response(
        JSON.stringify({ error: "请输入待分析的文本内容" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    if (text.length > 200000) {
      return new Response(
        JSON.stringify({ error: "文本过长，单次分析请限制在20万字以内。如需分析更长文本，请分段处理" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const config = new Config();
    const client = new LLMClient(config, customHeaders);

    const messages = [
      {
        role: "system" as const,
        content: SYSTEM_PROMPT,
      },
      {
        role: "user" as const,
        content: `请分析以下文本，提取其中的实体、关系和关键信息：\n\n${text}`,
      },
    ];

    const encoder = new TextEncoder();

    const stream = client.stream(messages, {
      model: "doubao-seed-2-0-lite-260215",
      temperature: 0.1,
      caching: "enabled",
    });

    const readableStream = new ReadableStream({
      async start(controller) {
        try {
          let fullContent = "";
          for await (const chunk of stream) {
            if (chunk.content) {
              const text = chunk.content.toString();
              fullContent += text;
              // Send chunk via SSE
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`)
              );
            }
          }
          // Try to parse the full content as JSON and send parsed result
          try {
            const jsonStart = fullContent.indexOf("{");
            const jsonEnd = fullContent.lastIndexOf("}");
            if (jsonStart !== -1 && jsonEnd !== -1) {
              const jsonStr = fullContent.slice(jsonStart, jsonEnd + 1);
              const parsed = JSON.parse(jsonStr);
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "complete", parsed })}\n\n`
                )
              );
            }
          } catch {
            // If parsing fails, just send done signal
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`)
            );
          }
        } catch (error) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "error", message: "分析过程出错" })}\n\n`
            )
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(readableStream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    console.error("Entity extraction error:", error);
    return new Response(
      JSON.stringify({ error: "服务器内部错误" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
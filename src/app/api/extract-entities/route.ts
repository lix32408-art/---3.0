import { NextRequest } from "next/server";
import { LLMClient, Config, HeaderUtils } from "coze-coding-dev-sdk";

/**
 * 从可能被截断的 JSON 字符串中提取实体、关系和摘要
 * 当 LLM 输出超长被截断时，标准 JSON.parse 会失败，
 * 此函数通过括号补全和正则兜底来尽可能多地恢复数据
 */
function extractFromTruncatedJSON(str: string): {
  entities: { name: string; type: string }[];
  relations: { subject: string; relation: string; object: string }[];
  summaries: { summary: string; tags: string[] }[];
} | null {
  // 1. 先尝试直接解析
  try {
    const jsonStart = str.indexOf("{");
    const jsonEnd = str.lastIndexOf("}");
    if (jsonStart !== -1 && jsonEnd !== -1) {
      const jsonStr = str.slice(jsonStart, jsonEnd + 1);
      const parsed = JSON.parse(jsonStr);
      return {
        entities: parsed.entities || [],
        relations: parsed.relations || [],
        summaries: parsed.summaries || [],
      };
    }
  } catch {}

  // 2. 尝试括号补全修复
  try {
    const start = str.indexOf("{");
    if (start !== -1) {
      let jsonStr = str.slice(start);
      let inString = false;
      let escape = false;
      const bracketStack: string[] = [];

      for (let i = 0; i < jsonStr.length; i++) {
        const ch = jsonStr[i];
        if (escape) { escape = false; continue; }
        if (ch === "\\" && inString) { escape = true; continue; }
        if (ch === '"') { inString = !inString; continue; }
        if (!inString) {
          if (ch === "{") bracketStack.push("}");
          else if (ch === "[") bracketStack.push("]");
          else if (ch === "}" || ch === "]") {
            if (bracketStack.length > 0) bracketStack.pop();
          }
        }
      }

      // 关闭未闭合的字符串
      if (inString) jsonStr += '"';
      // 关闭未闭合的括号
      while (bracketStack.length > 0) {
        jsonStr += bracketStack.pop();
      }

      const parsed = JSON.parse(jsonStr);
      return {
        entities: parsed.entities || [],
        relations: parsed.relations || [],
        summaries: parsed.summaries || [],
      };
    }
  } catch {}

  // 3. 正则兜底提取
  const entities: { name: string; type: string }[] = [];
  const relations: { subject: string; relation: string; object: string }[] = [];
  const summaries: { summary: string; tags: string[] }[] = [];

  // 提取实体
  const entityRegex = /\{\s*"name"\s*:\s*"([^"]+)"\s*,\s*"type"\s*:\s*"([^"]+)"\s*\}/g;
  let match;
  while ((match = entityRegex.exec(str)) !== null) {
    entities.push({ name: match[1], type: match[2] });
  }

  // 提取关系
  const relationRegex = /\{\s*"subject"\s*:\s*"([^"]+)"\s*,\s*"relation"\s*:\s*"([^"]+)"\s*,\s*"object"\s*:\s*"([^"]+)"\s*\}/g;
  while ((match = relationRegex.exec(str)) !== null) {
    relations.push({ subject: match[1], relation: match[2], object: match[3] });
  }

  // 提取摘要
  const summaryRegex = /\{\s*"summary"\s*:\s*"([^"]+)"\s*,\s*"tags"\s*:\s*\[([^\]]*)\]\s*\}/g;
  while ((match = summaryRegex.exec(str)) !== null) {
    const tags = match[2].match(/"([^"]+)"/g)?.map((t) => t.slice(1, -1)) || [];
    summaries.push({ summary: match[1], tags });
  }

  if (entities.length > 0 || relations.length > 0 || summaries.length > 0) {
    return { entities, relations, summaries };
  }

  return null;
}

const ALL_ENTITY_TYPES = [
  { type: "人物", desc: "历史人物、作者、学者、官员、名人等" },
  { type: "地点", desc: "古地名、现代地名、府、州、县、街巷、景观名称等" },
  { type: "机构", desc: "宗族、书院、学堂、宗祠、寺庙、藏书楼及其他建筑设施" },
  { type: "时间", desc: "朝代、年号、历史时期、日期等" },
  { type: "文化", desc: "民俗文化、节庆文化、非遗项目、文学艺术、信仰文化、海丝文化等" },
  { type: "事件", desc: "历史事件、祭祀活动、节庆活动、文化活动等" },
  { type: "建筑", desc: "城楼、书院、祠堂、戏台、园林景观、桥梁等设施" },
] as const;

function buildSystemPrompt(entityTypes?: string[], enabledModules?: { entities?: boolean; relations?: boolean; summaries?: boolean; tags?: boolean }): string {
  const modules = enabledModules || { entities: true, relations: true, summaries: true, tags: true };
  // Filter entity types based on selection; default to all if not provided
  const selectedTypes = entityTypes && entityTypes.length > 0
    ? ALL_ENTITY_TYPES.filter(t => entityTypes.includes(t.type))
    : ALL_ENTITY_TYPES;

  const entityTypeSection = selectedTypes
    .map(t => `| ${t.type} | ${t.desc} |`)
    .join("\n");

  const typeNames = selectedTypes.map(t => t.type);

  // Determine which output fields to include
  const outputFields: string[] = [];
  if (modules.entities) outputFields.push("entities");
  if (modules.relations) outputFields.push("relations");
  if (modules.summaries) outputFields.push("summaries");

  const outputFormatParts: string[] = [];
  if (modules.entities) {
    outputFormatParts.push('"entities":[{"name":"实体名","type":"类型"}]');
  }
  if (modules.relations) {
    outputFormatParts.push('"relations":[{"subject":"主体","relation":"关系","object":"客体"}]');
  }
  if (modules.summaries) {
    if (modules.tags) {
      outputFormatParts.push('"summaries":[{"summary":"不超过50字的段落摘要","tags":["标签1","标签2"]}]');
    } else {
      outputFormatParts.push('"summaries":[{"summary":"不超过50字的段落摘要"}]');
    }
  }

  const coreRequirements = [
    "- **穷尽提取**：必须提取文本中出现的所有相关内容，不得遗漏。宁可多标，不可漏标。",
    "- **仅提取指定类型**：只提取指定类型的实体，不要提取其他类型的实体。",
    "- **完整输出**：务必输出完整的JSON，不可在输出中途截断。",
    "- **紧凑格式**：每条记录用一行表示，不要添加多余的空格和换行，以节省输出长度。",
  ];

  let prompt = `你是一位专业的文化历史文献实体识别专家。请严格遵循以下标注规范，从给定文本中提取信息。

## 核心要求
${coreRequirements.join("\n")}

## 输出字段
请仅输出以下字段：${outputFields.join("、")}。不要输出其他字段。`;

  if (modules.entities) {
    prompt += `

## 实体类别
| 实体类型 | 说明 |
| --- | --- |
${entityTypeSection}

## 标注原则
- 最小标注原则：仅标注具有完整意义的最小实体单元
- 完整标注原则：优先标注完整名称（如"宁波府"而非"宁波"）
- 唯一标注原则：同一实体保持统一标注方式
- 客观标注原则：仅依据文本内容标注，不进行主观推断`;
  }

  if (modules.relations) {
    prompt += `

## 关系类型
采用"主体 → 关系 → 客体"的形式标注。常见关系：
- 地点: 包含/属于, 位于
- 人物: 出生于, 活动于, 任职, 创建/修建, 参与, 信仰, 纪念
- 机构: 位于, 举办, 管理
- 事件: 发生于, 由, 纪念
- 建筑: 位于, 修建/创建, 纪念, 属于
- 文化: 发生于, 由, 纪念`;
  }

  if (modules.summaries) {
    prompt += `

## 关键信息
- 摘要：不超过50字，按文本逻辑段落分别提取核心内容，客观陈述，完整语句`;
    if (modules.tags) {
      prompt += `
- 语义标签：从以下标签中选择（可多选）：历史沿革、人物事迹、教育文化、建筑园林、文学艺术、戏曲民俗、宗族信仰、城市发展、文化景观、文化基因`;
    }
  }

  prompt += `

## 输出格式
请严格按照以下JSON格式输出，不要包含任何其他文字。
${modules.summaries ? "注意：summaries应按文本的逻辑段落分组，每个逻辑段落独立生成一条摘要" + (modules.tags ? "和对应的语义标签" : "") + "。" : ""}

{${outputFormatParts.join(",")}}`;

  return prompt;
}

export async function POST(request: NextRequest) {
  try {
    const { text, entityTypes, enabledModules } = await request.json();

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

    const systemPrompt = buildSystemPrompt(entityTypes, enabledModules);
    const messages = [
      {
        role: "system" as const,
        content: systemPrompt,
      },
      {
        role: "user" as const,
        content: `请分析以下文本：\n\n${text}`,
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
          // Try to parse the full content using robust extraction
          const extracted = extractFromTruncatedJSON(fullContent);
          if (extracted) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ type: "complete", parsed: extracted })}\n\n`
              )
            );
          } else {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`)
            );
          }
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : String(error);
          console.error("Stream error:", errMsg);
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "error", message: `分析过程出错: ${errMsg}` })}\n\n`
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
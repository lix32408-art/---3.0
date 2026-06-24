"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  FileText,
  Link2,
  Upload,
  Loader2,
  AlertCircle,
  Sparkles,
  X,
  Download,
  FilePlus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Check,
} from "lucide-react";

// Entity type order and colors
const entityTypeOrder = ["人物", "地点", "机构", "时间", "文化", "事件", "建筑"] as const;
const ENTITY_COLORS: Record<string, string> = {
  人物: "bg-rose-100 text-rose-700 border-rose-200",
  地点: "bg-emerald-100 text-emerald-700 border-emerald-200",
  机构: "bg-purple-100 text-purple-700 border-purple-200",
  时间: "bg-amber-100 text-amber-700 border-amber-200",
  文化: "bg-blue-100 text-blue-700 border-blue-200",
  事件: "bg-orange-100 text-orange-700 border-orange-200",
  建筑: "bg-slate-100 text-slate-700 border-slate-200",
};
const ENTITY_COLORS_HEX: Record<string, string> = {
  人物: "#E74C5E",
  地点: "#2E9A6C",
  机构: "#7C5CBF",
  时间: "#D4943A",
  文化: "#3B82C4",
  事件: "#D96B3A",
  建筑: "#6B7B8D",
};
const TAG_COLORS: string[] = [
  "bg-amber-50 text-amber-700 border-amber-100",
  "bg-emerald-50 text-emerald-700 border-emerald-100",
  "bg-blue-50 text-blue-700 border-blue-100",
  "bg-rose-50 text-rose-700 border-rose-100",
  "bg-purple-50 text-purple-700 border-purple-100",
];

interface Entity {
  name: string;
  type: string;
}
interface Relation {
  subject: string;
  relation: string;
  object: string;
}
interface SummaryItem {
  summary: string;
  tags: string[];
}
interface ResultData {
  entities?: Entity[];
  relations?: Relation[];
  summary?: string;
  tags?: string[];
  summaries?: SummaryItem[];
}

interface BatchFile {
  id: string;
  name: string;
  content: string;
  status: "pending" | "processing" | "done" | "error";
  result?: ResultData;
  error?: string;
}

const CHUNK_SIZE = 50000; // Split large files into 50k char chunks

// Module toggle definition
interface EnabledModules {
  entities: boolean;
  relations: boolean;
  summaries: boolean;
  tags: boolean;
}
const DEFAULT_MODULES: EnabledModules = { entities: true, relations: true, summaries: true, tags: true };
const MODULE_LABELS: Record<keyof EnabledModules, string> = {
  entities: "识别类型",
  relations: "关系抽取",
  summaries: "摘要",
  tags: "语义标签",
};

// Split text into chunks
function splitIntoChunks(text: string, maxChunkSize: number): string[] {
  if (text.length <= maxChunkSize) return [text];
  
  const chunks: string[] = [];
  // Try to split at paragraph breaks first
  const paragraphs = text.split(/\n\n+/);
  let currentChunk = "";
  
  for (const para of paragraphs) {
    if (currentChunk.length + para.length + 2 > maxChunkSize) {
      if (currentChunk) chunks.push(currentChunk);
      currentChunk = para;
    } else {
      currentChunk += (currentChunk ? "\n\n" : "") + para;
    }
  }
  if (currentChunk) chunks.push(currentChunk);
  
  // If any chunk is still too large, split by fixed size
  const finalChunks: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length <= maxChunkSize) {
      finalChunks.push(chunk);
    } else {
      for (let i = 0; i < chunk.length; i += maxChunkSize) {
        finalChunks.push(chunk.slice(i, i + maxChunkSize));
      }
    }
  }
  
  return finalChunks;
}

// Merge results from multiple chunks
function mergeResults(results: ResultData[]): ResultData {
  const merged: ResultData = {
    entities: [],
    relations: [],
    summaries: [],
  };
  
  const entitySet = new Set<string>();
  for (const r of results) {
    if (r.entities) {
      for (const e of r.entities) {
        const key = `${e.type}:${e.name}`;
        if (!entitySet.has(key)) {
          entitySet.add(key);
          merged.entities!.push(e);
        }
      }
    }
    if (r.relations) merged.relations!.push(...r.relations);
    if (r.summaries) merged.summaries!.push(...r.summaries);
    // Handle legacy format
    if (r.summary && !r.summaries) {
      merged.summaries!.push({ summary: r.summary, tags: r.tags || [] });
    }
  }
  
  return merged;
}

// Robust JSON extraction from potentially truncated LLM output
function extractFromTruncatedJSON(str: string): ResultData | null {
  // 1. Try direct parse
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

  // 2. Try bracket completion repair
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

      if (inString) jsonStr += '"';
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

  // 3. Regex fallback extraction
  const entities: Entity[] = [];
  const relations: Relation[] = [];
  const summaries: SummaryItem[] = [];

  const entityRegex = /\{\s*"name"\s*:\s*"([^"]+)"\s*,\s*"type"\s*:\s*"([^"]+)"\s*\}/g;
  let match: RegExpExecArray | null;
  while ((match = entityRegex.exec(str)) !== null) {
    entities.push({ name: match[1], type: match[2] });
  }

  const relationRegex = /\{\s*"subject"\s*:\s*"([^"]+)"\s*,\s*"relation"\s*:\s*"([^"]+)"\s*,\s*"object"\s*:\s*"([^"]+)"\s*\}/g;
  while ((match = relationRegex.exec(str)) !== null) {
    relations.push({ subject: match[1], relation: match[2], object: match[3] });
  }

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

export default function EntityRecognitionPage() {
  const [inputMode, setInputMode] = useState<"text" | "url" | "file">("text");
  const [inputText, setInputText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawOutput, setRawOutput] = useState("");
  const [result, setResult] = useState<ResultData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Batch processing state
  const [batchFiles, setBatchFiles] = useState<BatchFile[]>([]);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [enabledEntityTypes, setEnabledEntityTypes] = useState<Set<string>>(
    new Set(entityTypeOrder)
  );
  const [enabledModules, setEnabledModules] = useState<EnabledModules>({ ...DEFAULT_MODULES });
  // Editing state
  const [editingEntity, setEditingEntity] = useState<{ index: number; field: "name" | "type"; value: string } | null>(null);
  const [editingRelation, setEditingRelation] = useState<{ index: number; field: "subject" | "relation" | "object"; value: string } | null>(null);
  const [editingSummary, setEditingSummary] = useState<{ index: number; value: string } | null>(null);
  const [editingTag, setEditingTag] = useState<{ summaryIndex: number; tagIndex: number; value: string } | null>(null);

  const getTextToAnalyze = useCallback(() => {
    if (inputMode === "text") return inputText;
    if (inputMode === "url") return inputText;
    if (inputMode === "file") {
      if (batchFiles.length > 0) {
        return batchFiles.map(f => f.content).join("\n\n--- 文件分隔 ---\n\n");
      }
      return inputText;
    }
    return "";
  }, [inputMode, inputText, batchFiles]);

  // Handle URL fetch
  const handleFetchUrl = useCallback(async () => {
    if (!urlInput.trim()) return;

    setIsFetchingUrl(true);
    setError(null);

    try {
      const response = await fetch("/api/fetch-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlInput.trim() }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "抓取失败");
      }

      setInputText(data.content);
      setError(null);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("抓取链接内容时出错");
      }
    } finally {
      setIsFetchingUrl(false);
    }
  }, [urlInput]);

  // Handle single file upload
  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    setError(null);

    const newFiles: BatchFile[] = [];

    for (const file of Array.from(files)) {
      try {
        let content: string;
        
        if (file.name.endsWith(".txt")) {
          const reader = new FileReader();
          content = await new Promise<string>((resolve, reject) => {
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(new Error("读取文件失败"));
            reader.readAsText(file);
          });
        } else {
          const formData = new FormData();
          formData.append("file", file);

          const response = await fetch("/api/upload-file", {
            method: "POST",
            body: formData,
          });

          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.error || "上传文件失败");
          }
          content = data.content;
        }

        newFiles.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: file.name,
          content,
          status: "pending",
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : `处理文件 ${file.name} 时出错`;
        setError(msg);
      }
    }

    if (newFiles.length > 0) {
      setBatchFiles(prev => [...prev, ...newFiles]);
      setIsBatchMode(newFiles.length > 1 || (newFiles[0]?.content.length > CHUNK_SIZE));
      if (newFiles.length === 1 && newFiles[0].content.length <= CHUNK_SIZE) {
        setInputText(newFiles[0].content);
      }
    }

    setIsUploading(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (files.length > 0 && fileInputRef.current) {
      const dt = new DataTransfer();
      for (const file of Array.from(files)) {
        dt.items.add(file);
      }
      fileInputRef.current.files = dt.files;
      fileInputRef.current.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const removeFile = useCallback((id: string) => {
    setBatchFiles(prev => {
      const newFiles = prev.filter(f => f.id !== id);
      if (newFiles.length === 0) {
        setIsBatchMode(false);
        setInputText("");
      } else if (newFiles.length === 1 && newFiles[0].content.length <= CHUNK_SIZE) {
        setIsBatchMode(false);
        setInputText(newFiles[0].content);
      }
      return newFiles;
    });
  }, []);

  const clearAllFiles = useCallback(() => {
    setBatchFiles([]);
    setIsBatchMode(false);
    setInputText("");
    setError(null);
  }, []);

  // Analyze a single chunk
  const analyzeChunk = useCallback(async (text: string, entityTypes?: Set<string>, modules?: EnabledModules): Promise<ResultData> => {
    const types = entityTypes || enabledEntityTypes;
    const mods = modules || enabledModules;
    const response = await fetch("/api/extract-entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, entityTypes: Array.from(types), enabledModules: mods }),
    });

    if (!response.ok) {
      const errData = await response.json();
      throw new Error(errData.error || "分析失败");
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error("无法获取响应流");

    const decoder = new TextDecoder();
    let buffer = "";
    let accumulatedOutput = "";
    let parsedResult: ResultData | null = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const data = line.slice(6).trim();
          if (!data) continue;
          try {
            const parsed = JSON.parse(data);
            if (parsed.content) {
              accumulatedOutput += parsed.content;
            } else if (parsed.type === "complete" && parsed.parsed) {
              parsedResult = parsed.parsed;
            } else if (parsed.type === "error") {
              throw new Error(parsed.message || "分析出错");
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && parseErr.message !== "分析出错") {
              // Skip JSON parse errors, but throw analysis errors
            }
          }
        }
      }
    }

    // Try to parse accumulated output using robust extraction
    if (!parsedResult && accumulatedOutput) {
      const extracted = extractFromTruncatedJSON(accumulatedOutput);
      if (extracted) {
        parsedResult = extracted;
      }
    }

    return parsedResult || { entities: [], relations: [], summaries: [] };
  }, []);

  // Analyze batch files
  const handleBatchAnalyze = useCallback(async () => {
    if (batchFiles.length === 0) return;

    setIsAnalyzing(true);
    setError(null);
    setResult(null);
    setRawOutput("");

    // Calculate total chunks
    const allChunks: { fileId: string; fileName: string; chunkIndex: number; chunk: string }[] = [];
    for (const file of batchFiles) {
      const chunks = splitIntoChunks(file.content, CHUNK_SIZE);
      for (let i = 0; i < chunks.length; i++) {
        allChunks.push({
          fileId: file.id,
          fileName: file.name,
          chunkIndex: i,
          chunk: chunks[i],
        });
      }
    }

    setBatchProgress({ current: 0, total: allChunks.length });

    // Process files/chunks sequentially
    const fileResults: Map<string, ResultData[]> = new Map();
    
    for (let i = 0; i < allChunks.length; i++) {
      const { fileId, fileName, chunkIndex, chunk } = allChunks[i];
      
      setBatchProgress({ current: i + 1, total: allChunks.length });
      setRawOutput(`正在处理: ${fileName} (第 ${chunkIndex + 1} 段)...\n总进度: ${i + 1}/${allChunks.length}`);
      
      // Mark file as processing
      setBatchFiles(prev => prev.map(f => 
        f.id === fileId && f.status === "pending" ? { ...f, status: "processing" } : f
      ));

      try {
        const chunkResult = await analyzeChunk(chunk, enabledEntityTypes, enabledModules);
        
        if (!fileResults.has(fileId)) {
          fileResults.set(fileId, []);
        }
        fileResults.get(fileId)!.push(chunkResult);
        
        // Update file status
        setBatchFiles(prev => prev.map(f => 
          f.id === fileId ? { ...f, status: "done", result: mergeResults(fileResults.get(fileId)!) } : f
        ));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "分析出错";
        setBatchFiles(prev => prev.map(f => 
          f.id === fileId ? { ...f, status: "error", error: msg } : f
        ));
        setError(`${fileName}: ${msg}`);
      }
    }

    // Merge all results
    const allResults: ResultData[] = [];
    for (const results of fileResults.values()) {
      if (results.length > 0) {
        allResults.push(mergeResults(results));
      }
    }

    if (allResults.length > 0) {
      const finalResult = mergeResults(allResults);
      setResult(finalResult);
    }

    setIsAnalyzing(false);
    setRawOutput("");
  }, [batchFiles, analyzeChunk, enabledEntityTypes, enabledModules]);

  // Analyze single text
  const handleAnalyze = useCallback(async () => {
    if (isBatchMode) {
      await handleBatchAnalyze();
      return;
    }

    const text = getTextToAnalyze();
    if (!text.trim()) return;

    // Check if text needs chunking
    if (text.length > CHUNK_SIZE) {
      setIsBatchMode(true);
      setBatchFiles([{
        id: `${Date.now()}-0`,
        name: "大文本",
        content: text,
        status: "pending",
      }]);
      return;
    }

    setIsAnalyzing(true);
    setError(null);
    setRawOutput("");
    setResult(null);

    try {
      const finalResult = await analyzeChunk(text, enabledEntityTypes, enabledModules);
      setResult(finalResult);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      }
    } finally {
      setIsAnalyzing(false);
    }
  }, [isBatchMode, handleBatchAnalyze, getTextToAnalyze, analyzeChunk, enabledEntityTypes, enabledModules]);

  // Result editing helpers
  const updateResult = useCallback((updater: (prev: ResultData) => ResultData) => {
    setResult(prev => prev ? updater(prev) : prev);
  }, []);

  const deleteEntity = useCallback((index: number) => {
    updateResult(prev => ({
      ...prev,
      entities: prev.entities?.filter((_, i) => i !== index),
    }));
  }, [updateResult]);

  const updateEntity = useCallback((index: number, field: "name" | "type", value: string) => {
    updateResult(prev => ({
      ...prev,
      entities: prev.entities?.map((e, i) => i === index ? { ...e, [field]: value } : e),
    }));
  }, [updateResult]);

  const addEntity = useCallback((type: string) => {
    updateResult(prev => ({
      ...prev,
      entities: [...(prev.entities || []), { name: "新实体", type }],
    }));
  }, [updateResult]);

  const deleteRelation = useCallback((index: number) => {
    updateResult(prev => ({
      ...prev,
      relations: prev.relations?.filter((_, i) => i !== index),
    }));
  }, [updateResult]);

  const updateRelation = useCallback((index: number, field: "subject" | "relation" | "object", value: string) => {
    updateResult(prev => ({
      ...prev,
      relations: prev.relations?.map((r, i) => i === index ? { ...r, [field]: value } : r),
    }));
  }, [updateResult]);

  const addRelation = useCallback(() => {
    updateResult(prev => ({
      ...prev,
      relations: [...(prev.relations || []), { subject: "主体", relation: "关系", object: "客体" }],
    }));
  }, [updateResult]);

  const deleteSummary = useCallback((index: number) => {
    updateResult(prev => ({
      ...prev,
      summaries: prev.summaries?.filter((_, i) => i !== index),
    }));
  }, [updateResult]);

  const updateSummary = useCallback((index: number, value: string) => {
    updateResult(prev => ({
      ...prev,
      summaries: prev.summaries?.map((s, i) => i === index ? { ...s, summary: value } : s),
    }));
  }, [updateResult]);

  const addSummary = useCallback(() => {
    updateResult(prev => ({
      ...prev,
      summaries: [...(prev.summaries || []), { summary: "新摘要", tags: [] }],
    }));
  }, [updateResult]);

  const deleteTag = useCallback((summaryIndex: number, tagIndex: number) => {
    updateResult(prev => ({
      ...prev,
      summaries: prev.summaries?.map((s, i) =>
        i === summaryIndex ? { ...s, tags: s.tags.filter((_, j) => j !== tagIndex) } : s
      ),
    }));
  }, [updateResult]);

  const updateTag = useCallback((summaryIndex: number, tagIndex: number, value: string) => {
    updateResult(prev => ({
      ...prev,
      summaries: prev.summaries?.map((s, i) =>
        i === summaryIndex ? { ...s, tags: s.tags.map((t, j) => j === tagIndex ? value : t) } : s
      ),
    }));
  }, [updateResult]);

  const addTag = useCallback((summaryIndex: number) => {
    updateResult(prev => ({
      ...prev,
      summaries: prev.summaries?.map((s, i) =>
        i === summaryIndex ? { ...s, tags: [...s.tags, "新标签"] } : s
      ),
    }));
  }, [updateResult]);

  // Export results
  const exportResult = useCallback((res: ResultData | null, raw: string) => {
    let exportData: Record<string, unknown>;
    
    if (batchFiles.length > 0) {
      exportData = {
        files: batchFiles.map(f => ({
          name: f.name,
          status: f.status,
          result: f.result,
          error: f.error,
        })),
        mergedResult: res,
      };
    } else if (res) {
      exportData = {
        entities: res.entities || [],
        relations: res.relations || [],
        summaries: res.summaries || (res.summary ? [{ summary: res.summary, tags: res.tags || [] }] : []),
      };
    } else {
      exportData = { rawOutput: raw };
    }

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `实体识别结果_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [batchFiles]);

  const textToAnalyze = getTextToAnalyze();
  const totalChars = batchFiles.reduce((sum, f) => sum + f.content.length, 0) || textToAnalyze.length;

  return (
    <div className="min-h-screen p-4 md:p-6" style={{ backgroundColor: "#F9F6F0" }}>
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-6 text-center">
          <h1 className="text-2xl md:text-3xl font-serif font-bold" style={{ color: "#4A3728" }}>
            文章实体识别工具
          </h1>
          <p className="text-sm mt-2" style={{ color: "#8B7355" }}>
            基于《文字标注规范3.0》的文化历史文献实体识别
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Input Panel - sticky on desktop */}
          <div className="w-full lg:w-80 lg:shrink-0">
            <div className="lg:sticky lg:top-4 space-y-4">
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0", backgroundColor: "#F0EBE0" }}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-serif" style={{ color: "#4A3728" }}>
                    输入方式
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* Mode Tabs */}
                  <div className="flex gap-1">
                    {(["text", "url", "file"] as const).map((mode) => (
                      <Button
                        key={mode}
                        variant={inputMode === mode ? "default" : "outline"}
                        size="sm"
                        onClick={() => setInputMode(mode)}
                        className="flex-1 text-xs gap-1"
                        style={{
                          backgroundColor: inputMode === mode ? "#4A3728" : "transparent",
                          borderColor: "#D4C5B0",
                          color: inputMode === mode ? "#F9F6F0" : "#4A3728",
                        }}
                      >
                        {mode === "text" && <FileText className="w-3 h-3" />}
                        {mode === "url" && <Link2 className="w-3 h-3" />}
                        {mode === "file" && <Upload className="w-3 h-3" />}
                        {mode === "text" ? "粘贴文本" : mode === "url" ? "输入链接" : "上传文件"}
                      </Button>
                    ))}
                  </div>

                  {/* Text Input */}
                  {inputMode === "text" && (
                    <Textarea
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      placeholder="粘贴待分析的文本内容..."
                      className="min-h-[160px] text-sm resize-y"
                      style={{ backgroundColor: "#F9F6F0", borderColor: "#D4C5B0" }}
                    />
                  )}

                  {/* URL Input */}
                  {inputMode === "url" && (
                    <div className="flex gap-2">
                      <Input
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="输入文章链接..."
                        className="text-sm"
                        style={{ backgroundColor: "#F9F6F0", borderColor: "#D4C5B0" }}
                      />
                      <Button
                        onClick={handleFetchUrl}
                        disabled={isFetchingUrl || !urlInput.trim()}
                        size="sm"
                        className="shrink-0"
                        style={{ backgroundColor: "#4A3728", color: "#F9F6F0" }}
                      >
                        {isFetchingUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : "抓取"}
                      </Button>
                    </div>
                  )}

                  {/* File Upload */}
                  {inputMode === "file" && (
                    <div
                      className="border rounded-lg p-3 text-center cursor-pointer hover:border-opacity-80 transition-colors"
                      style={{ borderColor: "#D4C5B0", backgroundColor: "#F9F6F0" }}
                      onDrop={handleDrop}
                      onDragOver={handleDragOver}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept=".txt,.pdf,.doc,.docx"
                        className="hidden"
                        onChange={handleFileSelect}
                      />
                      {isUploading ? (
                        <Loader2 className="w-5 h-5 mx-auto animate-spin" style={{ color: "#C9A87C" }} />
                      ) : (
                        <>
                          <Upload className="w-5 h-5 mx-auto mb-1" style={{ color: "#C9A87C" }} />
                          <p className="text-xs" style={{ color: "#4A3728" }}>
                            点击或拖拽上传文件
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: "#8B7355" }}>
                            支持 TXT、PDF、DOC、DOCX（可多选）
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {/* Batch Files List */}
                  {batchFiles.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium" style={{ color: "#4A3728" }}>
                          已上传 ({batchFiles.length})
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={clearAllFiles}
                          className="text-xs h-auto py-0.5 px-1.5"
                          style={{ color: "#8B7355" }}
                        >
                          <Trash2 className="w-3 h-3 mr-1" />
                          清空
                        </Button>
                      </div>
                      <div className="space-y-1 max-h-[120px] overflow-y-auto">
                        {batchFiles.map((file) => (
                          <div
                            key={file.id}
                            className="flex items-center gap-1.5 px-2 py-1.5 rounded text-xs"
                            style={{ backgroundColor: "#F9F6F0" }}
                          >
                            {file.status === "processing" && (
                              <Loader2 className="w-3 h-3 animate-spin shrink-0" style={{ color: "#C9A87C" }} />
                            )}
                            {file.status === "done" && (
                              <span className="w-3 h-3 rounded-full bg-emerald-500 flex items-center justify-center text-white text-[8px] shrink-0">✓</span>
                            )}
                            {file.status === "error" && (
                              <AlertCircle className="w-3 h-3 shrink-0" style={{ color: "#E74C5E" }} />
                            )}
                            {file.status === "pending" && (
                              <FileText className="w-3 h-3 shrink-0" style={{ color: "#8B7355" }} />
                            )}
                            <span className="truncate flex-1" style={{ color: "#4A3728" }}>
                              {file.name}
                            </span>
                            <span className="shrink-0" style={{ color: "#8B7355" }}>
                              {file.content.length}字
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => removeFile(file.id)}
                              className="h-auto p-0.5 shrink-0"
                              style={{ color: "#8B7355" }}
                            >
                              <X className="w-3 h-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                      <div className="text-xs px-2 py-1 rounded" style={{ backgroundColor: "#E8DDD0", color: "#4A3728" }}>
                        总计: {totalChars.toLocaleString()} 字
                        {totalChars > CHUNK_SIZE && (
                          <span className="ml-1" style={{ color: "#C9A87C" }}>
                            (分 {Math.ceil(totalChars / CHUNK_SIZE)} 段)
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Module Selection Card - separate card for better layout */}
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0", backgroundColor: "#F0EBE0" }}>
                <CardHeader className="pb-2 pt-3">
                  <CardTitle className="text-sm font-serif" style={{ color: "#4A3728" }}>
                    识别内容
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {(["entities", "relations", "summaries", "tags"] as const).map((mod) => (
                    <div key={mod}>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="flex items-center gap-1.5 text-xs cursor-pointer"
                          onClick={() => {
                            setEnabledModules(prev => ({ ...prev, [mod]: !prev[mod] }));
                          }}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded border flex items-center justify-center transition-all shrink-0"
                            style={{
                              borderColor: enabledModules[mod] ? "#4A3728" : "#D4C5B0",
                              backgroundColor: enabledModules[mod] ? "#4A3728" : "transparent",
                            }}
                          >
                            {enabledModules[mod] && (
                              <Check className="w-2.5 h-2.5" style={{ color: "#F9F6F0" }} />
                            )}
                          </span>
                          <span style={{ color: enabledModules[mod] ? "#4A3728" : "#8B7355" }}>
                            {MODULE_LABELS[mod]}
                          </span>
                        </button>
                      </div>
                      {/* Entity type sub-toggles */}
                      {mod === "entities" && enabledModules.entities && (
                        <div className="flex flex-wrap gap-1 mt-1.5 ml-5">
                          {entityTypeOrder.map((type) => {
                            const isEnabled = enabledEntityTypes.has(type);
                            return (
                              <button
                                key={type}
                                type="button"
                                onClick={() => {
                                  setEnabledEntityTypes(prev => {
                                    const next = new Set(prev);
                                    if (next.has(type)) next.delete(type);
                                    else next.add(type);
                                    return next;
                                  });
                                }}
                                className="text-[11px] px-2 py-0.5 rounded-full border transition-all cursor-pointer"
                                style={{
                                  borderColor: isEnabled ? ENTITY_COLORS_HEX[type] : "#D4C5B0",
                                  backgroundColor: isEnabled ? ENTITY_COLORS[type]?.split(" ")[0] : "transparent",
                                  color: isEnabled ? ENTITY_COLORS[type]?.split(" ")[1] : "#8B7355",
                                  opacity: isEnabled ? 1 : 0.5,
                                }}
                              >
                                {type}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className="text-[11px] px-2 py-0.5 rounded-full border transition-all cursor-pointer"
                            style={{ borderColor: "#D4C5B0", color: "#8B7355" }}
                            onClick={() => {
                              if (enabledEntityTypes.size === entityTypeOrder.length) {
                                setEnabledEntityTypes(new Set<string>());
                              } else {
                                setEnabledEntityTypes(new Set(entityTypeOrder));
                              }
                            }}
                          >
                            {enabledEntityTypes.size === entityTypeOrder.length ? "全不选" : "全选"}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Analyze Button */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: "#E8DDD0" }}>
                    <span className="text-xs" style={{ color: "#8B7355" }}>
                      {totalChars.toLocaleString()} 字
                    </span>
                    <Button
                      onClick={handleAnalyze}
                      disabled={isAnalyzing || totalChars === 0 || (!enabledModules.entities && !enabledModules.relations && !enabledModules.summaries)}
                      className="text-sm font-medium"
                      style={{ backgroundColor: "#4A3728", color: "#F9F6F0" }}
                    >
                      {isAnalyzing ? (
                        <>
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                          {batchProgress.total > 1 
                            ? `${batchProgress.current}/${batchProgress.total}`
                            : "分析中..."}
                        </>
                      ) : (
                        <>
                          <Sparkles className="mr-1.5 h-4 w-4" />
                          {batchFiles.length > 1 || totalChars > CHUNK_SIZE ? "批量分析" : "开始分析"}
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Annotation rules summary */}
                  <details className="text-xs" style={{ color: "#8B7355" }}>
                    <summary className="cursor-pointer font-medium">查看标注规则摘要</summary>
                    <div className="mt-1.5 space-y-0.5 pl-2 border-l-2" style={{ borderColor: "#C9A87C" }}>
                      <p><strong>实体类型：</strong>{Array.from(enabledEntityTypes).join("、") || "未选择"}</p>
                      <p><strong>标注原则：</strong>最小标注、完整名称、唯一标注、客观标注</p>
                      <p><strong>语义标签：</strong>历史沿革、人物事迹、教育文化、建筑园林等</p>
                    </div>
                  </details>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Result Panel */}
          <div className="flex-1 min-w-0 space-y-4">
            {/* Error */}
            {error && (
              <Card className="border-red-200 bg-red-50">
                <CardContent className="flex items-center gap-2 py-3 text-red-700 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </CardContent>
              </Card>
            )}

            {/* Progress during batch processing */}
            {isAnalyzing && batchProgress.total > 1 && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardContent className="py-4">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 animate-spin" style={{ color: "#C9A87C" }} />
                    <div className="flex-1">
                      <p className="text-sm" style={{ color: "#4A3728" }}>{rawOutput}</p>
                      <div className="mt-2 h-2 rounded-full overflow-hidden" style={{ backgroundColor: "#E8DDD0" }}>
                        <div 
                          className="h-full transition-all duration-300"
                          style={{ 
                            backgroundColor: "#C9A87C",
                            width: `${(batchProgress.current / batchProgress.total) * 100}%`
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Export Button */}
            {(result || batchFiles.some(f => f.result)) && !isAnalyzing && (
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => exportResult(result, rawOutput)}
                  className="text-xs gap-1.5"
                  style={{ borderColor: "#D4C5B0", color: "#4A3728" }}
                >
                  <Download className="w-3.5 h-3.5" />
                  导出为 JSON
                </Button>
              </div>
            )}

            {/* Analysis in Progress (single) */}
            {isAnalyzing && batchProgress.total <= 1 && !result && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardContent className="py-8">
                  <div className="flex flex-col items-center justify-center text-center gap-3">
                    <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#C9A87C" }} />
                    <p className="text-sm font-medium" style={{ color: "#4A3728" }}>正在分析文本，请稍候...</p>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Results Display */}
            {result && !isAnalyzing && (
              <>
                {/* Entities */}
                {enabledModules.entities && result.entities && result.entities.length > 0 && (
                  <div className="space-y-3">
                    {entityTypeOrder
                      .filter((type) => enabledEntityTypes.has(type))
                      .map((type) => {
                      const entitiesOfType = result.entities!.filter((e) => e.type === type);
                      if (entitiesOfType.length === 0) return null;
                      return (
                        <Card key={type} className="border shadow-sm" style={{ borderColor: ENTITY_COLORS[type]?.split(" ")[2] || "#E8DDD0" }}>
                          <CardHeader className="pb-1 pt-3">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: ENTITY_COLORS_HEX[type] }}
                              />
                              <CardTitle className="text-sm font-serif" style={{ color: "#4A3728" }}>
                                {type}
                              </CardTitle>
                              <span className="text-xs ml-auto" style={{ color: "#8B7355" }}>
                                {entitiesOfType.length} 个
                              </span>
                              <button
                                type="button"
                                className="p-1 rounded hover:bg-gray-100 transition-colors"
                                onClick={() => addEntity(type)}
                                title="添加实体"
                              >
                                <Plus className="w-3.5 h-3.5" style={{ color: "#8B7355" }} />
                              </button>
                            </div>
                          </CardHeader>
                          <CardContent className="pb-3">
                            <div className="flex flex-wrap gap-1.5">
                              {entitiesOfType.map((e) => {
                                const globalIdx = result.entities!.indexOf(e);
                                return (
                                  <div key={globalIdx} className="group relative inline-flex items-center">
                                    <Badge
                                      variant="outline"
                                      className="text-xs px-2 py-0.5 cursor-pointer hover:bg-opacity-20 transition-all"
                                      style={{
                                        borderColor: ENTITY_COLORS[type]?.split(" ")[2] || "#D4C5B0",
                                        color: ENTITY_COLORS[type]?.split(" ")[1] || "#4A3728",
                                        backgroundColor: ENTITY_COLORS[type]?.split(" ")[0] || "transparent",
                                      }}
                                      contentEditable
                                      suppressContentEditableWarning
                                      onBlur={(ev) => {
                                        const newName = ev.currentTarget.textContent?.trim();
                                        if (newName && newName !== e.name) {
                                          updateEntity(globalIdx, "name", newName);
                                        }
                                      }}
                                      onKeyDown={(ev) => {
                                        if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur(); }
                                      }}
                                    >
                                      {e.name}
                                    </Badge>
                                    <button
                                      type="button"
                                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-400 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => deleteEntity(globalIdx)}
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                )}

                {/* Relations */}
                {enabledModules.relations && result.relations && result.relations.length > 0 && (
                  <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                    <CardHeader className="pb-1 pt-3">
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-sm font-serif" style={{ color: "#4A3728" }}>
                          关系抽取
                          <span className="text-xs ml-2" style={{ color: "#8B7355" }}>
                            ({result.relations.length})
                          </span>
                        </CardTitle>
                        <button
                          type="button"
                          className="ml-auto p-1 rounded hover:bg-gray-100 transition-colors"
                          onClick={addRelation}
                          title="添加关系"
                        >
                          <Plus className="w-3.5 h-3.5" style={{ color: "#8B7355" }} />
                        </button>
                      </div>
                    </CardHeader>
                    <CardContent className="pb-3">
                      <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                        {result.relations.map((rel, i) => (
                          <div
                            key={i}
                            className="group flex items-center justify-between text-xs p-2.5 rounded-lg"
                            style={{ backgroundColor: "#F0EBE0" }}
                          >
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <span
                                className="font-medium truncate cursor-text outline-none focus:bg-white/60 focus:rounded px-0.5"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(ev) => {
                                  const val = ev.currentTarget.textContent?.trim();
                                  if (val && val !== rel.subject) updateRelation(i, "subject", val);
                                }}
                                onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur(); } }}
                              >
                                {rel.subject}
                              </span>
                              <span className="shrink-0" style={{ color: "#C9A87C" }}>→</span>
                              <Badge
                                variant="outline"
                                className="text-xs px-2 py-0.5 shrink-0 cursor-text outline-none"
                                style={{ borderColor: "#C9A87C", color: "#8B7355", backgroundColor: "#F9F6F0" }}
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(ev) => {
                                  const val = ev.currentTarget.textContent?.trim();
                                  if (val && val !== rel.relation) updateRelation(i, "relation", val);
                                }}
                                onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur(); } }}
                              >
                                {rel.relation}
                              </Badge>
                              <span className="shrink-0" style={{ color: "#C9A87C" }}>→</span>
                              <span
                                className="truncate cursor-text outline-none focus:bg-white/60 focus:rounded px-0.5"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(ev) => {
                                  const val = ev.currentTarget.textContent?.trim();
                                  if (val && val !== rel.object) updateRelation(i, "object", val);
                                }}
                                onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur(); } }}
                              >
                                {rel.object}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="ml-2 p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity text-red-400 hover:text-red-600"
                              onClick={() => deleteRelation(i)}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Summaries */}
                {enabledModules.summaries && result.summaries && result.summaries.length > 0 && (
                  <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                    <CardHeader className="pb-1 pt-3">
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-sm font-serif" style={{ color: "#4A3728" }}>
                          摘要
                          <span className="text-xs ml-2" style={{ color: "#8B7355" }}>
                            ({result.summaries.length} 段)
                          </span>
                        </CardTitle>
                        <button
                          type="button"
                          className="ml-auto p-1 rounded hover:bg-gray-100 transition-colors"
                          onClick={addSummary}
                          title="添加摘要"
                        >
                          <Plus className="w-3.5 h-3.5" style={{ color: "#8B7355" }} />
                        </button>
                      </div>
                    </CardHeader>
                    <CardContent className="pb-3 space-y-2">
                      {result.summaries.map((s, i) => (
                        <div
                          key={i}
                          className="group p-3 rounded-lg space-y-2"
                          style={{ backgroundColor: "#F0EBE0" }}
                        >
                          <div className="flex items-start gap-2">
                            <span
                              className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium shrink-0 mt-0.5"
                              style={{ backgroundColor: "#C9A87C", color: "#4A3728" }}
                            >
                              {i + 1}
                            </span>
                            <p
                              className="text-sm leading-relaxed flex-1 cursor-text outline-none focus:bg-white/60 focus:rounded p-0.5"
                              contentEditable
                              suppressContentEditableWarning
                              onBlur={(ev) => {
                                const val = ev.currentTarget.textContent?.trim();
                                if (val && val !== s.summary) updateSummary(i, val);
                              }}
                            >
                              {s.summary}
                            </p>
                            <button
                              type="button"
                              className="p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity text-red-400 hover:text-red-600 shrink-0"
                              onClick={() => deleteSummary(i)}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {/* Tags */}
                          {enabledModules.tags && s.tags && s.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pl-8 items-center">
                              {s.tags.map((tag, j) => (
                                <div key={j} className="group/tag relative inline-flex items-center">
                                  <Badge
                                    variant="outline"
                                    className="text-xs px-2 py-0.5 cursor-text outline-none"
                                    style={{
                                      borderColor: TAG_COLORS[j % TAG_COLORS.length].split(" ")[2],
                                      color: TAG_COLORS[j % TAG_COLORS.length].split(" ")[1],
                                      backgroundColor: TAG_COLORS[j % TAG_COLORS.length].split(" ")[0],
                                    }}
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(ev) => {
                                      const val = ev.currentTarget.textContent?.trim();
                                      if (val && val !== tag) updateTag(i, j, val);
                                    }}
                                    onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur(); } }}
                                  >
                                    {tag}
                                  </Badge>
                                  <button
                                    type="button"
                                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-400 text-white flex items-center justify-center opacity-0 group-hover/tag:opacity-100 transition-opacity"
                                    onClick={() => deleteTag(i, j)}
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                className="text-xs px-1.5 py-0.5 rounded border border-dashed transition-colors"
                                style={{ borderColor: "#D4C5B0", color: "#8B7355" }}
                                onClick={() => addTag(i)}
                              >
                                + 标签
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {/* Empty state */}
                {(!result.entities?.length && !result.relations?.length && !result.summaries?.length) && (
                  <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                    <CardContent className="py-8 text-center">
                      <p className="text-sm" style={{ color: "#8B7355" }}>
                        未识别到有效内容，请检查文本是否包含文化历史相关信息。
                      </p>
                    </CardContent>
                  </Card>
                )}
              </>
            )}

            {/* Initial empty state */}
            {!result && !isAnalyzing && !error && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardContent className="py-12 text-center">
                  <FileText className="w-12 h-12 mx-auto mb-4" style={{ color: "#C9A87C" }} />
                  <p className="text-sm font-medium" style={{ color: "#4A3728" }}>
                    请输入文本或上传文件进行分析
                  </p>
                  <p className="text-xs mt-2" style={{ color: "#8B7355" }}>
                    支持批量处理多个文件和大文本（自动分段）
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Loader2,
  Sparkles,
  AlertCircle,
  Link2,
  Upload,
  FileText,
  CheckCircle2,
  X,
  ExternalLink,
} from "lucide-react";

const ENTITY_COLORS: Record<string, string> = {
  人物: "bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-900/30 dark:text-rose-300",
  地点: "bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-300",
  机构: "bg-violet-100 text-violet-700 border-violet-300 dark:bg-violet-900/30 dark:text-violet-300",
  时间: "bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-900/30 dark:text-amber-300",
  文化: "bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-900/30 dark:text-blue-300",
  事件: "bg-orange-100 text-orange-700 border-orange-300 dark:bg-orange-900/30 dark:text-orange-300",
  建筑: "bg-slate-200 text-slate-700 border-slate-400 dark:bg-slate-800 dark:text-slate-300",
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

const TAG_COLORS: Record<string, string> = {
  历史沿革: "bg-stone-100 text-stone-700",
  人物事迹: "bg-rose-50 text-rose-600",
  教育文化: "bg-indigo-50 text-indigo-600",
  建筑园林: "bg-sky-50 text-sky-600",
  文学艺术: "bg-pink-50 text-pink-600",
  戏曲民俗: "bg-fuchsia-50 text-fuchsia-600",
  宗族信仰: "bg-purple-50 text-purple-600",
  城市发展: "bg-teal-50 text-teal-600",
  文化景观: "bg-cyan-50 text-cyan-600",
  文化基因: "bg-lime-50 text-lime-600",
};

function exportResult(result: ResultData | null, rawOutput: string) {
  const exportData: Record<string, unknown> = {};
  
  // Try to parse rawOutput as JSON if no structured result
  if (result) {
    exportData.entities = result.entities || [];
    exportData.relations = result.relations || [];
    exportData.summaries = result.summaries || [];
    // Also include old format for backward compat
    if (result.summary) {
      exportData.summary = result.summary;
      exportData.tags = result.tags;
    }
  } else {
    // Try to extract JSON from raw output
    try {
      const jsonStart = rawOutput.indexOf("{");
      const jsonEnd = rawOutput.lastIndexOf("}");
      if (jsonStart !== -1 && jsonEnd !== -1) {
        const parsed = JSON.parse(rawOutput.slice(jsonStart, jsonEnd + 1));
        exportData.entities = parsed.entities || [];
        exportData.relations = parsed.relations || [];
        exportData.summaries = parsed.summaries || [];
        const summariesArr = exportData.summaries as SummaryItem[];
        if (!summariesArr.length && parsed.summary) {
          exportData.summaries = [{ summary: parsed.summary, tags: parsed.tags || [] }];
        }
      }
    } catch {
      exportData.rawOutput = rawOutput;
    }
  }

  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `实体识别结果_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

type InputMode = "text" | "url" | "file";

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
  entities: Entity[];
  relations: Relation[];
  summary?: string;
  tags?: string[];
  summaries?: SummaryItem[];
}

export default function Home() {
  const [inputMode, setInputMode] = useState<InputMode>("text");
  const [inputText, setInputText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [fileInfo, setFileInfo] = useState<{ name: string; content: string } | null>(null);
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawOutput, setRawOutput] = useState("");
  const [result, setResult] = useState<ResultData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const getTextToAnalyze = useCallback(() => {
    if (inputMode === "text") return inputText;
    if (inputMode === "url") return inputText;
    if (inputMode === "file") return fileInfo?.content || "";
    return "";
  }, [inputMode, inputText, fileInfo]);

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

  // Handle file upload
  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setError(null);

    try {
      // For txt files, read directly on frontend
      if (file.name.endsWith(".txt")) {
        const reader = new FileReader();
        const content = await new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("读取文件失败"));
          reader.readAsText(file);
        });
        setFileInfo({ name: file.name, content });
        setInputText(content);
      } else {
        // For PDF/Office, upload to backend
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

        setFileInfo({ name: data.filename, content: data.content });
        setInputText(data.content);
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("处理文件时出错");
      }
    } finally {
      setIsUploading(false);
      // Reset file input
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) {
      const input = fileInputRef.current;
      if (input) {
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const clearFile = useCallback(() => {
    setFileInfo(null);
    setInputText("");
  }, []);

  // Analyze entities
  const handleAnalyze = useCallback(async () => {
    const text = getTextToAnalyze();
    if (!text.trim()) return;

    setIsAnalyzing(true);
    setError(null);
    setRawOutput("");
    setResult(null);

    try {
      const response = await fetch("/api/extract-entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      if (!response.ok) {
        let errMsg = "请求失败";
        try {
          const errData = await response.json();
          if (errData.error) errMsg = errData.error;
        } catch {
          // ignore parse error
        }
        throw new Error(errMsg);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("无法获取响应流");

      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedOutput = "";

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
                setRawOutput(accumulatedOutput);
              } else if (parsed.type === "complete" && parsed.parsed) {
                setResult(parsed.parsed);
                accumulatedOutput = "";
              } else if (parsed.type === "error") {
                setError(parsed.message || "分析出错");
              }
            } catch {
              // Skip invalid JSON
            }
          }
        }
      }

      if (accumulatedOutput) {
        tryExtractJson(accumulatedOutput);
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      }
    } finally {
      setIsAnalyzing(false);
    }
  }, [getTextToAnalyze]);

  // Fallback JSON extraction
  useEffect(() => {
    if (!isAnalyzing && rawOutput && !result) {
      tryExtractJson(rawOutput);
    }
  }, [isAnalyzing, rawOutput, result]);

  function tryExtractJson(text: string) {
    try {
      const jsonStart = text.indexOf("{");
      const jsonEnd = text.lastIndexOf("}");
      if (jsonStart !== -1 && jsonEnd !== -1) {
        const jsonStr = text.slice(jsonStart, jsonEnd + 1);
        const parsed = JSON.parse(jsonStr);
        if (parsed.entities || parsed.summaries || parsed.summary) {
          setResult(parsed);
        }
      }
    } catch {
      // ignore
    }
  }

  const groupedEntities = result?.entities?.reduce<Record<string, Entity[]>>(
    (acc, entity) => {
      if (!acc[entity.type]) acc[entity.type] = [];
      acc[entity.type].push(entity);
      return acc;
    },
    {}
  ) ?? {};

  const entityTypeOrder = ["人物", "地点", "机构", "时间", "文化", "事件", "建筑"];
  const textToAnalyze = getTextToAnalyze();

  return (
    <div className="min-h-screen" style={{ backgroundColor: "#F9F6F0" }}>
      {/* Header */}
      <header className="border-b px-6 py-4" style={{ borderColor: "#E8DDD0", backgroundColor: "#F0EBE0" }}>
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#4A3728" }}>
            <Sparkles className="w-4 h-4 text-[#C9A87C]" />
          </div>
          <h1 className="text-lg font-semibold" style={{ color: "#4A3728" }}>
            文章实体识别工具
          </h1>
          <span className="text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: "#E8DDD0", color: "#8B7355" }}>
            文字标注规范 3.0
          </span>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Input Panel */}
          <div className="lg:col-span-2">
            <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0", backgroundColor: "#F0EBE0" }}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-medium" style={{ color: "#4A3728" }}>
                    输入内容
                  </CardTitle>
                  {/* Input Mode Tabs */}
                  <div className="flex gap-1 bg-[#E8DDD0] rounded-lg p-0.5">
                    {[
                      { mode: "text" as InputMode, icon: FileText, label: "文本" },
                      { mode: "url" as InputMode, icon: Link2, label: "链接" },
                      { mode: "file" as InputMode, icon: Upload, label: "文件" },
                    ].map(({ mode, icon: Icon, label }) => (
                      <button
                        key={mode}
                        onClick={() => setInputMode(mode)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs transition-colors ${
                          inputMode === mode
                            ? "bg-[#4A3728] text-[#F9F6F0]"
                            : "text-[#6B5B4B] hover:bg-[#D4C5B0]"
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Text Mode */}
                {inputMode === "text" && (
                  <Textarea
                    placeholder="粘贴待分析的文章文本（支持地方志、族谱、碑刻、古籍文献等）..."
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    className="min-h-[320px] resize-y text-sm leading-relaxed"
                    style={{
                      backgroundColor: "#F9F6F0",
                      borderColor: "#D4C5B0",
                      color: "#2C2416",
                    }}
                    disabled={isAnalyzing}
                  />
                )}

                {/* URL Mode */}
                {inputMode === "url" && (
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <input
                        type="url"
                        placeholder="输入文章链接，支持网页、PDF等..."
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        className="flex-1 rounded-md border px-3 py-2 text-sm outline-none transition-colors focus-visible:border-[#4A3728]"
                        style={{
                          backgroundColor: "#F9F6F0",
                          borderColor: "#D4C5B0",
                          color: "#2C2416",
                        }}
                        disabled={isFetchingUrl}
                        onKeyDown={(e) => e.key === "Enter" && handleFetchUrl()}
                      />
                      <Button
                        onClick={handleFetchUrl}
                        disabled={isFetchingUrl || !urlInput.trim()}
                        className="shrink-0 text-sm"
                        style={{ backgroundColor: "#4A3728", color: "#F9F6F0" }}
                      >
                        {isFetchingUrl ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ExternalLink className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    {inputText && inputMode === "url" && (
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-xs font-medium text-emerald-700">内容已获取</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="ml-auto h-6 px-2 text-xs"
                            onClick={() => { setInputText(""); setUrlInput(""); }}
                          >
                            <X className="w-3 h-3 mr-1" />清除
                          </Button>
                        </div>
                        <Textarea
                          value={inputText}
                          onChange={(e) => setInputText(e.target.value)}
                          className="min-h-[260px] resize-y text-sm leading-relaxed"
                          style={{
                            backgroundColor: "#F9F6F0",
                            borderColor: "#D4C5B0",
                            color: "#2C2416",
                          }}
                          disabled={isAnalyzing}
                        />
                      </div>
                    )}
                    {!inputText && (
                      <div className="flex flex-col items-center justify-center py-12 text-center" style={{ color: "#8B7355" }}>
                        <Link2 className="w-10 h-10 mb-2 opacity-50" />
                        <p className="text-xs">输入链接后点击获取，<br />支持网页文章、PDF 文档等</p>
                      </div>
                    )}
                  </div>
                )}

                {/* File Mode */}
                {inputMode === "file" && (
                  <div className="space-y-3">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.pdf,.doc,.docx"
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                    {!fileInfo ? (
                      <div
                        onDrop={handleDrop}
                        onDragOver={handleDragOver}
                        onClick={() => fileInputRef.current?.click()}
                        className="border-2 border-dashed rounded-lg py-12 px-4 text-center cursor-pointer transition-colors hover:bg-[#E8DDD0]/50"
                        style={{ borderColor: "#D4C5B0", color: "#8B7355" }}
                      >
                        <Upload className="w-10 h-10 mx-auto mb-2 opacity-50" />
                        <p className="text-sm font-medium mb-1">点击上传或拖拽文件到此处</p>
                        <p className="text-xs">支持 TXT、PDF、DOC、DOCX 格式</p>
                      </div>
                    ) : (
                      <div>
                        <div className="flex items-center gap-3 p-3 rounded-lg mb-3" style={{ backgroundColor: "#F9F6F0" }}>
                          <div className="w-10 h-10 rounded flex items-center justify-center" style={{ backgroundColor: "#E8DDD0" }}>
                            <FileText className="w-5 h-5" style={{ color: "#4A3728" }} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate" style={{ color: "#2C2416" }}>{fileInfo.name}</p>
                            <p className="text-xs" style={{ color: "#8B7355" }}>
                              {fileInfo.content.length} 字符
                            </p>
                          </div>
                          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={clearFile}>
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                        <Textarea
                          value={fileInfo.content}
                          onChange={(e) => setFileInfo({ ...fileInfo, content: e.target.value })}
                          className="min-h-[220px] resize-y text-sm leading-relaxed"
                          style={{
                            backgroundColor: "#F9F6F0",
                            borderColor: "#D4C5B0",
                            color: "#2C2416",
                          }}
                          disabled={isAnalyzing}
                        />
                      </div>
                    )}
                    {isUploading && (
                      <div className="flex items-center justify-center gap-2 py-2 text-sm" style={{ color: "#4A3728" }}>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        正在处理文件...
                      </div>
                    )}
                  </div>
                )}

                {/* Analyze Button */}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs" style={{ color: "#8B7355" }}>
                    {inputMode === "file" && fileInfo
                      ? `${fileInfo.content.length} 字`
                      : `${inputText.length} 字`}
                  </span>
                  <Button
                    onClick={handleAnalyze}
                    disabled={
                      isAnalyzing ||
                      !textToAnalyze.trim() ||
                      textToAnalyze.length > 200000
                    }
                    className="text-sm font-medium"
                    style={{
                      backgroundColor: "#4A3728",
                      color: "#F9F6F0",
                    }}
                  >
                    {isAnalyzing ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        分析中...
                      </>
                    ) : (
                      <>
                        <Sparkles className="mr-2 h-4 w-4" />
                        开始分析
                      </>
                    )}
                  </Button>
                </div>

                {/* Annotation rules summary */}
                <details className="text-xs" style={{ color: "#8B7355" }}>
                  <summary className="cursor-pointer font-medium">查看标注规则摘要</summary>
                  <div className="mt-2 space-y-1 pl-2 border-l-2" style={{ borderColor: "#C9A87C" }}>
                    <p><strong>实体类型：</strong>人物、地点、机构、时间、文化、事件、建筑</p>
                    <p><strong>标注原则：</strong>最小标注、完整名称、唯一标注、客观标注</p>
                    <p><strong>语义标签：</strong>历史沿革、人物事迹、教育文化、建筑园林、文学艺术、戏曲民俗、宗族信仰、城市发展、文化景观、文化基因</p>
                  </div>
                </details>
              </CardContent>
            </Card>
          </div>

          {/* Result Panel */}
          <div className="lg:col-span-3 space-y-4">
            {/* Error */}
            {error && (
              <Card className="border-red-200 bg-red-50">
                <CardContent className="flex items-center gap-2 py-3 text-red-700 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </CardContent>
              </Card>
            )}

            {/* Export Button */}
            {(result || rawOutput) && (
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => exportResult(result, rawOutput)}
                  className="text-xs gap-1.5"
                  style={{ borderColor: "#D4C5B0", color: "#4A3728" }}
                >
                  <FileText className="w-3.5 h-3.5" />
                  导出为 JSON
                </Button>
              </div>
            )}

            {/* Analysis in Progress */}
            {isAnalyzing && !result && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardContent className="py-8">
                  <div className="flex flex-col items-center justify-center text-center gap-3">
                    <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#C9A87C" }} />
                    <div>
                      <p className="text-sm font-medium" style={{ color: "#4A3728" }}>正在分析文本，请稍候...</p>
                      <p className="text-xs mt-1" style={{ color: "#8B7355" }}>
                        AI 正在识别实体、抽取关系、生成摘要
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Raw Output Fallback (when JSON parse fails) */}
            {rawOutput && !result && !isAnalyzing && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2" style={{ color: "#4A3728" }}>
                    <FileText className="w-4 h-4" />
                    分析原始输出
                    <Badge variant="secondary" className="ml-1 text-xs">JSON</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-sm leading-relaxed whitespace-pre-wrap font-mono bg-[#F9F6F0] p-3 rounded-md max-h-[400px] overflow-auto" style={{ color: "#4A3728" }}>
                    {rawOutput}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Entities Display */}
            {result && result.entities && result.entities.length > 0 && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium flex items-center gap-2" style={{ color: "#4A3728" }}>
                    实体识别
                    <Badge variant="secondary" className="ml-1 text-xs">
                      {result.entities.length} 个
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="max-h-[400px]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {entityTypeOrder.map((type) => {
                        const entities = groupedEntities[type];
                        if (!entities || entities.length === 0) return null;
                        return (
                          <div key={type} className="p-3 rounded-md" style={{ backgroundColor: "#F9F6F0" }}>
                            <h4 className="text-xs font-medium mb-2 flex items-center gap-2" style={{ color: "#8B7355" }}>
                              <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: ENTITY_COLORS_HEX[type], }} />
                              {type}
                              <span className="ml-auto">({entities.length})</span>
                            </h4>
                            <div className="flex flex-wrap gap-1.5">
                              {entities.map((entity, i) => (
                                <Badge
                                  key={`${entity.name}-${i}`}
                                  variant="outline"
                                  className={`text-xs px-2 py-0.5 ${ENTITY_COLORS[type] || ""}`}
                                >
                                  {entity.name}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            )}

            {/* Relations Display */}
            {result && result.relations && result.relations.length > 0 && (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium flex items-center gap-2" style={{ color: "#4A3728" }}>
                    关系抽取
                    <Badge variant="secondary" className="ml-1 text-xs">
                      {result.relations.length} 条
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="max-h-[300px]">
                    <div className="space-y-2">
                      {result.relations.map((rel, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2 text-sm py-2 px-3 rounded-md"
                          style={{ backgroundColor: "#F9F6F0" }}
                        >
                          <span className="font-medium min-w-fit" style={{ color: "#4A3728" }}>{rel.subject}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: "#E8DDD0", color: "#6B5B4B", fontFeatureSettings: '"palt"' }}>
                            {rel.relation}
                          </span>
                          <span className="font-medium min-w-fit" style={{ color: "#4A3728" }}>{rel.object}</span>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            )}

            {/* Key Info Display - Multi-section */}
            {(() => {
              const summaries = result?.summaries;
              const summaryCount = summaries?.length ?? 0;
              const hasKeyInfo = summaryCount > 0 || result?.summary;
              if (!hasKeyInfo) return null;
              return (
              <Card className="border shadow-sm" style={{ borderColor: "#E8DDD0" }}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium flex items-center gap-2" style={{ color: "#4A3728" }}>
                    关键信息
                    {summaryCount > 1 && (
                      <Badge variant="secondary" className="ml-1 text-xs">
                        {summaryCount} 条
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                  {summaries && summaryCount > 0 ? (
                    summaries.map((item, idx) => (
                      <div key={idx} className={idx < summaryCount - 1 ? "pb-4 border-b" : ""} style={{ borderColor: "#E8DDD0" }}>
                        <div className="flex items-center gap-2 mb-2">
                          <span className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-medium shrink-0" style={{ backgroundColor: "#C9A87C", color: "#fff" }}>
                            {idx + 1}
                          </span>
                          <span className="text-[10px] font-medium tracking-wide uppercase" style={{ color: "#8B7355" }}>段落摘要</span>
                        </div>
                        <p className="text-sm leading-relaxed ml-7 mb-2" style={{ color: "#2C2416" }}>{item.summary}</p>
                        {item.tags && item.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 ml-7">
                            {item.tags.map((tag, ti) => (
                              <Badge
                                key={ti}
                                variant="secondary"
                                className={`text-xs px-2 py-0.5 ${TAG_COLORS[tag] || "bg-gray-100 text-gray-600"}`}
                              >
                                {tag}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  ) : result?.summary ? (
                    <div>
                      <p className="text-sm leading-relaxed mb-2" style={{ color: "#2C2416" }}>{result.summary}</p>
                      {result.tags && result.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {result.tags.map((tag, ti) => (
                            <Badge
                              key={ti}
                              variant="secondary"
                              className={`text-xs px-2 py-0.5 ${TAG_COLORS[tag] || "bg-gray-100 text-gray-600"}`}
                            >
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
              );
            })()}

            {/* Empty State */}
            {!rawOutput && !result && !isAnalyzing && !error && (
              <div className="flex flex-col items-center justify-center h-full min-h-[400px] text-center">
                <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4" style={{ backgroundColor: "#F0EBE0" }}>
                  <Sparkles className="w-7 h-7" style={{ color: "#C9A87C" }} />
                </div>
                <h3 className="text-base font-medium mb-1" style={{ color: "#4A3728" }}>
                  等待分析
                </h3>
                <p className="text-sm max-w-xs" style={{ color: "#8B7355" }}>
                  支持三种输入方式：直接粘贴文本、输入链接抓取、或上传 TXT/PDF/DOC 文件
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Multi-Format Export & Drag-and-Drop Lossless Import Modal
 *
 * Supports:
 * - Mermaid Flowchart DSL (.mmd) preview, copy & download
 * - Full Project JSON (.neuro.json) preview, copy & download
 * - Standalone vector SVG image
 * - High-resolution PNG image
 * - Drag-and-drop import of `.neuro.json` (the only project exchange format, ADR-0003)
 */

import React, { useState, useMemo } from 'react';
import {
  X,
  Download,
  Copy,
  Check,
  FileJson,
  FileCode2,
  Image as ImageIcon,
  FileType2,
  Sparkles,
} from 'lucide-react';
import type { FlowDirection } from '../../types/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import {
  exportProjectAsJson,
  exportProjectAsJsonWithAssets,
  exportPageAsMermaid,
  exportCanvasAsSvg,
  exportCanvasAsPng,
  downloadTextFile,
  downloadDataUrl,
  registerExportStore,
} from '../../utils/exportUtils.ts';
import { useMessages } from '../../i18n/index.ts';

registerExportStore(useProjectStore);

export interface ExportModalProps {
  isOpen?: boolean;
  onClose: () => void;
  canvasElement?: HTMLElement | null;
}

type ExportFormatTab = 'mermaid' | 'json' | 'svg' | 'png';

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen = true,
  onClose,
  canvasElement,
}) => {
  const project = useProjectStore((s) => s.project);
  const activePageId = useProjectStore((s) => s.activePageId);
  const pages = useProjectStore((s) => s.pages);
  const nodes = useProjectStore((s) => s.nodes);
  const edges = useProjectStore((s) => s.edges);

  const [activeTab, setActiveTab] = useState<ExportFormatTab>('mermaid');
  const m = useMessages();
  const [mermaidDirection, setMermaidDirection] = useState<FlowDirection>('TB');
  const [copiedFormat, setCopiedFormat] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const activePage = pages[activePageId];
  const safeSlug = useMemo(
    () =>
      (project.name || 'creative-neuro')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'creative-neuro',
    [project.name]
  );

  const mermaidDsl = useMemo(
    () => exportPageAsMermaid(mermaidDirection, activePageId),
    [mermaidDirection, activePageId, pages, nodes, edges]
  );

  const jsonPayload = useMemo(
    () => exportProjectAsJson(),
    [project, pages, nodes, edges, activePageId]
  );

  const svgPayload = useMemo(
    () => exportCanvasAsSvg(activePage),
    [activePage, nodes, edges, project]
  );

  if (!isOpen) return null;

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFormat(label);
      setTimeout(() => setCopiedFormat(null), 2000);
    } catch {
      // Fallback copy via temporary textarea
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedFormat(label);
      setTimeout(() => setCopiedFormat(null), 2000);
    }
  };

  const handleDownloadMermaid = () => {
    downloadTextFile(
      mermaidDsl,
      `${safeSlug}-${activePage?.title || 'flow'}.mmd`,
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadJson = async () => {
    const fullJson = await exportProjectAsJsonWithAssets();
    downloadTextFile(
      fullJson,
      `${safeSlug}.neuro.json`,
      'application/json;charset=utf-8'
    );
  };

  const handleDownloadSvg = () => {
    downloadTextFile(
      svgPayload,
      `${safeSlug}.svg`,
      'image/svg+xml;charset=utf-8'
    );
  };

  const handleDownloadPng = async () => {
    setIsExportingPng(true);
    try {
      const targetEl =
        canvasElement ||
        (typeof document !== 'undefined'
          ? (document.querySelector('.react-flow') as HTMLElement | null) ||
            (document.querySelector('.react-flow__viewport') as HTMLElement | null)
          : null);

      const pngResult = await exportCanvasAsPng(targetEl, { page: activePage });
      downloadDataUrl(pngResult.dataUrl, `${safeSlug}.png`);
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onClose}
      data-testid="export-modal-backdrop"
    >
      <div
        className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-slate-100"
        onClick={(e) => e.stopPropagation()}
        data-testid="export-modal"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {m.export.title}
              </h2>
              <p className="text-xs text-slate-400">
                {m.export.subtitle}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label={m.export.close}
            data-testid="close-export-modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Format Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-slate-800 flex items-center gap-1 bg-slate-950/40 overflow-x-auto">
          <button
            onClick={() => setActiveTab('mermaid')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'mermaid'
                ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
            data-testid="export-tab-mermaid"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>Mermaid DSL</span>
          </button>

          <button
            onClick={() => setActiveTab('json')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'json'
                ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
            data-testid="export-tab-json"
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>.neuro.json</span>
          </button>

          <button
            onClick={() => setActiveTab('svg')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'svg'
                ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
            data-testid="export-tab-svg"
          >
            <FileType2 className="w-3.5 h-3.5" />
            <span>.svg</span>
          </button>

          <button
            onClick={() => setActiveTab('png')}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'png'
                ? 'border-indigo-500 text-indigo-400 bg-indigo-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
            data-testid="export-tab-png"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{m.export.pngTab}</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-6 flex-1 overflow-y-auto space-y-4">
          {activeTab === 'mermaid' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-300">
                    Active Page: {activePage?.title || 'Current Page'}
                  </span>
                  <select
                    value={mermaidDirection}
                    onChange={(e) => setMermaidDirection(e.target.value as FlowDirection)}
                    className="bg-slate-800 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    aria-label={m.export.direction}
                  >
                    <option value="TB">{m.export.dirTB}</option>
                    <option value="LR">{m.export.dirLR}</option>
                    <option value="BT">{m.export.dirBT}</option>
                    <option value="RL">{m.export.dirRL}</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopy(mermaidDsl, 'mermaid')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                    data-testid="copy-mermaid-btn"
                  >
                    {copiedFormat === 'mermaid' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{m.export.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{m.export.copyDsl}</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={handleDownloadMermaid}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition"
                    data-testid="download-mermaid-btn"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{m.export.downloadMmd}</span>
                  </button>
                </div>
              </div>
              <pre
                className="w-full h-64 p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs text-indigo-200 overflow-auto"
                data-testid="mermaid-export-preview"
              >
                {mermaidDsl}
              </pre>
            </div>
          )}

          {activeTab === 'json' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">
                  {m.export.jsonHint}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopy(jsonPayload, 'json')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                    data-testid="copy-json-btn"
                  >
                    {copiedFormat === 'json' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{m.export.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{m.export.copyJson}</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={handleDownloadJson}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition"
                    data-testid="download-json-btn"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{m.export.downloadJson}</span>
                  </button>
                </div>
              </div>
              <pre
                className="w-full h-64 p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs text-emerald-300 overflow-auto"
                data-testid="json-export-preview"
              >
                {jsonPayload}
              </pre>
            </div>
          )}

          {activeTab === 'svg' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">
                  {m.export.svgHint}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleCopy(svgPayload, 'svg')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                    data-testid="copy-svg-btn"
                  >
                    {copiedFormat === 'svg' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{m.export.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{m.export.copySvg}</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={handleDownloadSvg}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition"
                    data-testid="download-svg-btn"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{m.export.downloadSvg}</span>
                  </button>
                </div>
              </div>
              <pre
                className="w-full h-64 p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs text-sky-300 overflow-auto"
                data-testid="svg-export-preview"
              >
                {svgPayload}
              </pre>
            </div>
          )}

          {activeTab === 'png' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      {m.export.pngTitle}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {m.export.pngHint}
                    </p>
                  </div>
                  <button
                    onClick={handleDownloadPng}
                    disabled={isExportingPng}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white shadow-md transition shrink-0"
                    data-testid="download-png-btn"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {isExportingPng ? m.export.encodingPng : m.export.downloadPng}
                    </span>
                  </button>
                </div>

              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ExportModal;

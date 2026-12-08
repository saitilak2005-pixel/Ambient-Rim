import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, Folder } from 'lucide-react';
import { DOTNET_FILES, DotnetSourceFile, downloadDotnetProjectZip } from '../data/dotnetFiles';

const GROUPS: DotnetSourceFile['group'][] = ['Project', 'Windows', 'Services', 'Docs'];

export function SourceCodeStudio() {
  const [selectedPath, setSelectedPath] = useState<string>(DOTNET_FILES[0].path);
  const [copied, setCopied] = useState(false);

  const activeFile = useMemo(
    () => DOTNET_FILES.find((f) => f.path === selectedPath) ?? DOTNET_FILES[0],
    [selectedPath]
  );

  const lineCount = useMemo(() => activeFile.content.split('\n').length, [activeFile.content]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in restricted sandbox
    }
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-56px)] max-w-7xl flex-col gap-4 overflow-hidden px-4 py-5 sm:px-6 lg:flex-row">
      {/* Left File Explorer */}
      <aside className="flex max-h-56 shrink-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 lg:max-h-none lg:w-72">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Folder className="h-4 w-4 text-amber-400" />
            <span className="font-display text-xs font-semibold text-zinc-100">
              AmbientVisualizer ({DOTNET_FILES.length} files)
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-3">
          {GROUPS.map((group) => {
            const files = DOTNET_FILES.filter((f) => f.group === group);
            return (
              <div key={group}>
                <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {files.map((file) => {
                    const selected = file.path === activeFile.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedPath(file.path)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                          selected
                            ? 'bg-white/12 font-semibold text-white'
                            : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                        }`}
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                        <span className="truncate font-mono text-[11.5px]">{file.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Code Viewer */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <div className="truncate font-mono text-xs font-semibold text-zinc-100">
              {activeFile.path}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-zinc-400">{activeFile.summary}</p>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] tabular-nums text-zinc-500">
              {lineCount} lines
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/12"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={downloadDotnetProjectZip}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:bg-amber-400"
            >
              <Download className="h-3.5 w-3.5" />
              Export .zip
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-[#07080b] p-4">
          <pre className="font-mono text-xs leading-relaxed text-zinc-200">
            <code>{activeFile.content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}

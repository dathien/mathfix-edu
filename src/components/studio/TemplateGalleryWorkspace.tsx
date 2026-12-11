import React, { useEffect, useMemo, useState } from 'react';
import {
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  FolderPlus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  applyTemplateMetadata,
  BUILT_IN_DOCUMENT_TEMPLATES,
  DEFAULT_TEMPLATE_META,
  deletePersonalTemplate,
  DocumentTemplateCategory,
  DocumentTemplateMeta,
  loadPersonalTemplates,
  savePersonalTemplate,
  StudioDocumentTemplate,
  TEMPLATE_CATEGORY_LABELS,
} from '../../data/documentTemplatesData';
import { processDocumentText } from '../../engine/parser';
import { exportDocxFile } from '../../engine/docxExporter';
import { MathContent } from './MathContent';

export interface TemplateGalleryWorkspaceProps {
  onOpenInLatexStudio: (latexSource: string, title: string) => void;
  onOpenInWordWorkspace: (plainSource: string, title: string) => void;
}

const CATEGORIES: Array<'all' | 'custom' | DocumentTemplateCategory> = [
  'all',
  'exams',
  'answer_sheets',
  'review_outlines',
  'teaching_docs',
  'books_monographs',
  'beamer_slides',
  'admin_docs',
  'custom',
];

export const TemplateGalleryWorkspace: React.FC<TemplateGalleryWorkspaceProps> = ({
  onOpenInLatexStudio,
  onOpenInWordWorkspace,
}) => {
  const [category, setCategory] = useState<'all' | 'custom' | DocumentTemplateCategory>('all');
  const [subjectFilter, setSubjectFilter] = useState<'all' | 'math' | 'physics' | 'chemistry' | 'general'>('all');
  const [query, setQuery] = useState('');
  const [personalTemplates, setPersonalTemplates] = useState<StudioDocumentTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string>(BUILT_IN_DOCUMENT_TEMPLATES[0].id);
  const [meta, setMeta] = useState<DocumentTemplateMeta>(DEFAULT_TEMPLATE_META);
  const [customLatexOverride, setCustomLatexOverride] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<'rendered' | 'latex'>('rendered');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    loadPersonalTemplates().then(setPersonalTemplates).catch(() => {});
  }, []);

  const allTemplates = useMemo(
    () => [...personalTemplates, ...BUILT_IN_DOCUMENT_TEMPLATES],
    [personalTemplates]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTemplates.filter((t) => {
      if (category === 'custom' && !t.isCustom) return false;
      if (category !== 'all' && category !== 'custom' && t.category !== category) return false;
      if (subjectFilter !== 'all' && t.subject !== subjectFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [allTemplates, category, subjectFilter, query]);

  const selectedTemplate = useMemo(
    () => allTemplates.find((t) => t.id === selectedId) || filtered[0] || BUILT_IN_DOCUMENT_TEMPLATES[0],
    [allTemplates, filtered, selectedId]
  );

  const rendered = useMemo(() => applyTemplateMetadata(selectedTemplate, meta), [selectedTemplate, meta]);
  const activeLatex = customLatexOverride !== null ? customLatexOverride : rendered.latex;

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((p) => (p === msg ? null : p)), 3200);
  };

  const handleSavePersonalCopy = async () => {
    const copy: StudioDocumentTemplate = {
      ...selectedTemplate,
      id: `custom_tpl_${Date.now().toString(36)}`,
      title: `${selectedTemplate.title} (Bản cá nhân)`,
      isCustom: true,
      latexTemplate: activeLatex,
      plainTemplate: rendered.plain,
    };
    await savePersonalTemplate(copy);
    const updated = await loadPersonalTemplates();
    setPersonalTemplates(updated);
    setSelectedId(copy.id);
    setCustomLatexOverride(null);
    showToast('Đã lưu bản sao cá nhân vào Kho mẫu của bạn.');
  };

  const handleDeletePersonal = async (id: string) => {
    await deletePersonalTemplate(id);
    const updated = await loadPersonalTemplates();
    setPersonalTemplates(updated);
    setSelectedId(BUILT_IN_DOCUMENT_TEMPLATES[0].id);
    showToast('Đã xóa mẫu cá nhân.');
  };

  const handleDownloadTex = () => {
    const blob = new Blob([activeLatex], { type: 'application/x-tex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedTemplate.id}.tex`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportWord = async () => {
    const doc = processDocumentText(rendered.plain, 'plain', [], 'auto');
    await exportDocxFile(doc, `${selectedTemplate.id}.docx`);
    showToast('Đã xuất tài liệu Word (.docx) kèm công thức OMML.');
  };

  return (
    <div className="flex h-full min-h-[calc(100vh-140px)] flex-col bg-slate-50 text-[15px]">
      {/* Category & Search Bar */}
      <div className="border-b border-slate-200 bg-white px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900">
              Kho {BUILT_IN_DOCUMENT_TEMPLATES.length} mẫu tài liệu chuẩn GDPT 2018
            </h2>
            <p className="text-[14px] text-slate-600">
              Xem trước, tùy biến thông tin trường/môn/mã đề, mở thẳng vào LaTeX Studio hoặc xuất Word OMML / LaTeX.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm mẫu đề thi, giáo án, sách..."
                className="w-64 rounded-xl border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-[15px]"
              />
            </div>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value as typeof subjectFilter)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-[15px]"
            >
              <option value="all">Tất cả môn</option>
              <option value="math">Toán học</option>
              <option value="physics">Vật lí</option>
              <option value="chemistry">Hóa học</option>
              <option value="general">Dùng chung</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const label =
              cat === 'all'
                ? `Tất cả (${BUILT_IN_DOCUMENT_TEMPLATES.length})`
                : cat === 'custom'
                ? `Mẫu cá nhân (${personalTemplates.length})`
                : TEMPLATE_CATEGORY_LABELS[cat];
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-[14px] font-semibold transition ${
                  category === cat
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[15px] font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Split Layout: Template List (left) | Customization & Preview (right) */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[380px_1fr]">
        {/* Left List */}
        <div className="overflow-y-auto border-r border-slate-200 bg-white p-3 space-y-2">
          <div className="px-1 text-[14px] font-semibold text-slate-500">
            Hiển thị {filtered.length} mẫu phù hợp
          </div>
          {filtered.map((tpl) => {
            const active = tpl.id === selectedTemplate.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setSelectedId(tpl.id);
                  setCustomLatexOverride(null);
                }}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold text-slate-900 leading-snug">{tpl.title}</div>
                  {tpl.isCustom && (
                    <span className="shrink-0 text-[12px] font-semibold text-emerald-700">Cá nhân</span>
                  )}
                </div>
                <p className="mt-1 text-[13.5px] text-slate-600 line-clamp-2">{tpl.summary}</p>
                <div className="mt-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-500">
                  <span>{TEMPLATE_CATEGORY_LABELS[tpl.category].replace(/\s*\(\d+\)/, '')}</span>
                  <span>·</span>
                  <span>Lớp {tpl.grade}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Preview & Metadata Customizer */}
        <div className="flex flex-col overflow-y-auto p-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900">{selectedTemplate.title}</h3>
                <p className="text-[14px] text-slate-600">{selectedTemplate.summary}</p>
              </div>
              {selectedTemplate.isCustom && (
                <button
                  type="button"
                  onClick={() => handleDeletePersonal(selectedTemplate.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-[14px] font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" /> Xóa mẫu
                </button>
              )}
            </div>

            {/* Metadata customization form */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-[14px]">
              <div>
                <label className="block font-semibold text-slate-700">Sở / Phòng GD&ĐT</label>
                <input
                  type="text"
                  value={meta.departmentName}
                  onChange={(e) => setMeta((m) => ({ ...m, departmentName: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Tên trường</label>
                <input
                  type="text"
                  value={meta.schoolName}
                  onChange={(e) => setMeta((m) => ({ ...m, schoolName: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Môn học</label>
                <input
                  type="text"
                  value={meta.subjectName}
                  onChange={(e) => setMeta((m) => ({ ...m, subjectName: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Năm học</label>
                <input
                  type="text"
                  value={meta.academicYear}
                  onChange={(e) => setMeta((m) => ({ ...m, academicYear: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Thời gian (phút)</label>
                <input
                  type="number"
                  min={10}
                  max={240}
                  value={meta.durationMinutes}
                  onChange={(e) => setMeta((m) => ({ ...m, durationMinutes: Number(e.target.value) || 45 }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Mã đề</label>
                <input
                  type="text"
                  value={meta.examCode}
                  onChange={(e) => setMeta((m) => ({ ...m, examCode: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => onOpenInLatexStudio(activeLatex, selectedTemplate.title)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-[15px] font-semibold text-white hover:bg-blue-700"
              >
                <Code2 className="h-4 w-4" />
                <span>Mở & biên dịch trong LaTeX Studio</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenInWordWorkspace(rendered.plain, selectedTemplate.title)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-[15px] font-semibold text-blue-800 hover:bg-blue-100"
              >
                <FileText className="h-4 w-4" />
                <span>Mở trong Soạn thảo Công thức</span>
              </button>
              <button
                type="button"
                onClick={handleExportWord}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" />
                <span>Xuất Word (.docx)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadTex}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" />
                <span>Tải .tex</span>
              </button>
              <button
                type="button"
                onClick={handleSavePersonalCopy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[14.5px] font-medium text-emerald-800 hover:bg-emerald-100"
              >
                <FolderPlus className="h-4 w-4" />
                <span>Lưu bản sao cá nhân</span>
              </button>
            </div>
          </div>

          {/* Rendered Math Preview / Editable LaTeX Source */}
          <div className="flex-1 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[14.5px]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('rendered')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold cursor-pointer ${
                    previewTab === 'rendered'
                      ? 'bg-white text-[#0B4F8A] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Eye className="h-4 w-4" /> Xem trước công thức
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('latex')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-semibold cursor-pointer ${
                    previewTab === 'latex'
                      ? 'bg-white text-[#0B4F8A] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Code2 className="h-4 w-4" /> Chỉnh sửa mã LaTeX
                </button>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(activeLatex);
                    showToast('Đã sao chép mã nguồn mẫu vào clipboard.');
                  } catch {
                    showToast('Hãy sao chép trực tiếp từ ô mã.');
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[14.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="h-4 w-4" /> Sao chép mã LaTeX
              </button>
            </div>

            {previewTab === 'rendered' ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-[15.5px] text-slate-900 leading-relaxed">
                <MathContent content={rendered.plain} />
              </div>
            ) : (
              <textarea
                value={activeLatex}
                onChange={(e) => setCustomLatexOverride(e.target.value)}
                rows={18}
                className="w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-[14px] leading-relaxed text-emerald-300"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default TemplateGalleryWorkspace;

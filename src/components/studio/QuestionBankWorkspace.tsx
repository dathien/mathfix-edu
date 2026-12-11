import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Code2,
  Download,
  FileArchive,
  Gamepad2,
  Plus,
  Presentation,
  Radio,
  Shuffle,
  Square,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BankQuestionItem,
  buildMasterAnswerKeyTable,
  COGNITIVE_LEVEL_LABELS,
  CognitiveLevel,
  deleteBankQuestion,
  ExamMatrixRow,
  generateMixedExamSet,
  importTextIntoBankItems,
  loadQuestionBank,
  MixedExamVariant,
  QUESTION_KIND_LABELS,
  saveBankQuestion,
  saveManyBankQuestions,
  selectQuestionsFromMatrix,
} from '../../engine/questionBankEngine';
import type { StudioQuestionItem, StudioQuestionKind } from '../../engine/exTestParser';
import { importDocxFromArrayBuffer } from '../../engine/docxImporter';
import { exportDocxFile } from '../../engine/docxExporter';
import { processDocumentText } from '../../engine/parser';

export interface QuestionBankWorkspaceProps {
  incomingQuestions?: StudioQuestionItem[] | null;
  onOpenLatexInStudio: (tex: string, title: string) => void;
  onSendToPresentation: (questions: StudioQuestionItem[], title: string) => void;
  onSendToArena: (questions: StudioQuestionItem[], title: string) => void;
  onSendToOnlineExam: (questions: StudioQuestionItem[], title: string) => void;
  onSendToScorm: (questions: StudioQuestionItem[], title: string) => void;
}

type BankSubTab = 'bank' | 'matrix' | 'mixer';

export const QuestionBankWorkspace: React.FC<QuestionBankWorkspaceProps> = ({
  incomingQuestions,
  onOpenLatexInStudio,
  onSendToPresentation,
  onSendToArena,
  onSendToOnlineExam,
  onSendToScorm,
}) => {
  const [subTab, setSubTab] = useState<BankSubTab>('bank');
  const [bank, setBank] = useState<BankQuestionItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Bank filters
  const [filterSubject, setFilterSubject] = useState<'all' | 'math' | 'physics' | 'chemistry'>('all');
  const [filterGrade, setFilterGrade] = useState<'all' | '10' | '11' | '12'>('all');
  const [filterLevel, setFilterLevel] = useState<'all' | CognitiveLevel>('all');
  const [filterKind, setFilterKind] = useState<'all' | StudioQuestionKind>('all');
  const [searchText, setSearchText] = useState('');

  // Quick import box
  const [showImportBox, setShowImportBox] = useState(false);
  const [importText, setImportText] = useState('');
  const fileImportRef = useRef<HTMLInputElement | null>(null);

  // Matrix rows
  const [matrixRows, setMatrixRows] = useState<ExamMatrixRow[]>([
    {
      id: 'mr_1',
      topic: 'Tất cả',
      kind: 'mcq',
      nbCount: 2,
      thCount: 1,
      vdCount: 0,
      vdcCount: 0,
      pointsPerQuestion: 0.25,
      learningOutcome: 'Nhận biết và vận dụng công thức cốt lõi Toán – Lí – Hóa.',
    },
    {
      id: 'mr_2',
      topic: 'Tất cả',
      kind: 'true_false',
      nbCount: 0,
      thCount: 1,
      vdCount: 0,
      vdcCount: 0,
      pointsPerQuestion: 1.0,
      learningOutcome: 'Đánh giá đúng/sai nhận định khoa học trong bài toán thực tiễn.',
    },
    {
      id: 'mr_3',
      topic: 'Tất cả',
      kind: 'short_answer',
      nbCount: 0,
      thCount: 2,
      vdCount: 1,
      vdcCount: 0,
      pointsPerQuestion: 0.5,
      learningOutcome: 'Tính toán chính xác đáp số trả lời ngắn.',
    },
  ]);

  // Mixer config
  const [examTitle, setExamTitle] = useState('Đề kiểm tra tổng hợp GDPT 2018');
  const [examCodesText, setExamCodesText] = useState('101, 102, 103, 104');
  const [mixSeed, setMixSeed] = useState('MATHFIX-2026');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [mixedVariants, setMixedVariants] = useState<MixedExamVariant[]>([]);
  const [activeVariantIdx, setActiveVariantIdx] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((p) => (p === msg ? null : p)), 3500);
  };

  useEffect(() => {
    loadQuestionBank().then((items) => {
      setBank(items);
      setSelectedIds(new Set(items.map((i) => i.id)));
    });
  }, []);

  // Merge incoming questions sent from LaTeX Studio
  useEffect(() => {
    if (!incomingQuestions || incomingQuestions.length === 0) return;
    const now = Date.now();
    const mapped: BankQuestionItem[] = incomingQuestions.map((q, i) => ({
      ...q,
      id: `studio_${now.toString(36)}_${i}`,
      chapter: q.topic || 'Nhập từ LaTeX Studio',
      lesson: 'Đề soạn trong Studio',
      topic: q.topic || 'Tổng hợp',
      level: q.level || 'TH',
      createdAt: now,
      updatedAt: now,
    }));
    saveManyBankQuestions(mapped).then(() => {
      setBank((prev) => [...mapped, ...prev]);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        mapped.forEach((m) => next.add(m.id));
        return next;
      });
      showToast(`Đã lưu ${mapped.length} câu hỏi từ LaTeX Studio vào Ngân hàng.`);
    });
  }, [incomingQuestions]);

  const filteredBank = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return bank.filter((item) => {
      if (filterSubject !== 'all' && item.subject !== filterSubject) return false;
      if (filterGrade !== 'all' && item.grade !== filterGrade) return false;
      if (filterLevel !== 'all' && (item.level || 'TH') !== filterLevel) return false;
      if (filterKind !== 'all' && item.kind !== filterKind) return false;
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        (item.topic || '').toLowerCase().includes(q) ||
        (item.chapter || '').toLowerCase().includes(q)
      );
    });
  }, [bank, filterGrade, filterKind, filterLevel, filterSubject, searchText]);

  const selectedQuestions = useMemo(
    () => bank.filter((q) => selectedIds.has(q.id)),
    [bank, selectedIds]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddBlankQuestion = async () => {
    const now = Date.now();
    const item: BankQuestionItem = {
      id: `bk_custom_${now.toString(36)}`,
      kind: 'mcq',
      subject: filterSubject === 'all' ? 'math' : filterSubject,
      grade: filterGrade === 'all' ? '12' : filterGrade,
      chapter: 'Chủ đề mới',
      lesson: 'Bài mới',
      topic: 'Tổng hợp',
      level: 'TH',
      prompt: 'Nhập nội dung câu hỏi mới (hỗ trợ công thức $...$)...',
      options: [
        { id: 'o1', label: 'A', content: 'Đáp án đúng', isCorrect: true },
        { id: 'o2', label: 'B', content: 'Phương án nhiễu 1', isCorrect: false },
        { id: 'o3', label: 'C', content: 'Phương án nhiễu 2', isCorrect: false },
        { id: 'o4', label: 'D', content: 'Phương án nhiễu 3', isCorrect: false },
      ],
      solution: 'Lời giải chi tiết.',
      points: 0.25,
      createdAt: now,
      updatedAt: now,
    };
    await saveBankQuestion(item);
    setBank((prev) => [item, ...prev]);
    setSelectedIds((prev) => new Set(prev).add(item.id));
    showToast('Đã thêm câu hỏi mới vào Ngân hàng.');
  };

  const handleDeleteQuestion = async (id: string) => {
    await deleteBankQuestion(id);
    setBank((prev) => prev.filter((q) => q.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleImportRawText = async () => {
    const imported = importTextIntoBankItems(importText, {
      subject: filterSubject === 'all' ? undefined : filterSubject,
      grade: filterGrade === 'all' ? '12' : filterGrade,
    });
    if (imported.length === 0) {
      showToast('Không nhận diện được câu hỏi nào. Hãy dùng định dạng "Câu 1. ..." hoặc "\\begin{ex}...\\end{ex}".');
      return;
    }
    await saveManyBankQuestions(imported);
    setBank((prev) => [...imported, ...prev]);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      imported.forEach((m) => next.add(m.id));
      return next;
    });
    setImportText('');
    setShowImportBox(false);
    showToast(`Đã nhập ${imported.length} câu hỏi vào Ngân hàng.`);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      let text = '';
      if (file.name.toLowerCase().endsWith('.docx')) {
        const res = await importDocxFromArrayBuffer(await file.arrayBuffer());
        text = res.text;
      } else {
        text = await file.text();
      }
      const imported = importTextIntoBankItems(text);
      if (imported.length > 0) {
        await saveManyBankQuestions(imported);
        setBank((prev) => [...imported, ...prev]);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          imported.forEach((m) => next.add(m.id));
          return next;
        });
        showToast(`Đã trích xuất ${imported.length} câu hỏi từ tệp ${file.name}.`);
      } else {
        showToast('Không tìm thấy câu hỏi hợp lệ trong tệp.');
      }
    } catch {
      showToast('Không thể đọc tệp đã chọn.');
    }
  };

  const handleBuildFromMatrix = () => {
    const { selected, shortfalls } = selectQuestionsFromMatrix(bank, matrixRows, mixSeed);
    setSelectedIds(new Set(selected.map((s) => s.id)));
    setSubTab('mixer');
    if (shortfalls.length > 0) {
      showToast(`Đã chọn ${selected.length} câu theo ma trận (thiếu ở một số ô: ${shortfalls[0]}).`);
    } else {
      showToast(`Đã sinh đề đúng Ma trận (${selected.length} câu hỏi). Chuyển sang Trộn đề!`);
    }
  };

  const handleMixExams = () => {
    if (selectedQuestions.length === 0) {
      showToast('Hãy chọn ít nhất 1 câu hỏi từ Ngân hàng trước khi trộn đề.');
      return;
    }
    const codes = examCodesText
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const variants = generateMixedExamSet(selectedQuestions, {
      title: examTitle,
      examCodes: codes.length > 0 ? codes : ['101', '102'],
      shuffleQuestionsWithinType: shuffleQuestions,
      shuffleOptions,
      baseSeed: mixSeed,
    });
    setMixedVariants(variants);
    setActiveVariantIdx(0);
    showToast(`Đã trộn thành công ${variants.length} mã đề có hạt giống cố định (Seed: ${mixSeed}).`);
  };

  const masterAnswerTable = useMemo(() => buildMasterAnswerKeyTable(mixedVariants), [mixedVariants]);
  const activeVariant = mixedVariants[activeVariantIdx] || null;

  const handleDownloadAnswerCsv = () => {
    if (!masterAnswerTable.csv) return;
    const blob = new Blob(['\uFEFF' + masterAnswerTable.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bang-dap-an-tong-hop.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportVariantDocx = async (variant: MixedExamVariant) => {
    const doc = processDocumentText(variant.plainSource, 'plain', [], 'auto');
    await exportDocxFile(doc, `de-thi-ma-${variant.examCode}.docx`);
    showToast(`Đã xuất Word OMML (.docx) cho Mã đề ${variant.examCode}.`);
  };

  return (
    <div className="flex h-full min-h-[calc(100vh-140px)] flex-col bg-slate-50 text-[15px]">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
          {([
            { id: 'bank', label: `Ngân hàng câu hỏi (${bank.length})` },
            { id: 'matrix', label: 'Ma trận & Bảng đặc tả' },
            { id: 'mixer', label: `Trộn đề & Đáp án (${selectedQuestions.length} câu đã chọn)` },
          ] as Array<{ id: BankSubTab; label: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-[15px] font-semibold transition ${
                subTab === tab.id ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Direct handoff of currently selected/mixed exam to other Studio workspaces */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={selectedQuestions.length === 0}
            onClick={() => onSendToPresentation(activeVariant?.questions || selectedQuestions, examTitle)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[14px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40"
          >
            <Presentation className="h-4 w-4" /> Trình chiếu
          </button>
          <button
            type="button"
            disabled={selectedQuestions.length === 0}
            onClick={() => onSendToArena(activeVariant?.questions || selectedQuestions, examTitle)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[14px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40"
          >
            <Gamepad2 className="h-4 w-4" /> Game Arena
          </button>
          <button
            type="button"
            disabled={selectedQuestions.length === 0}
            onClick={() => onSendToOnlineExam(activeVariant?.questions || selectedQuestions, examTitle)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[14px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40"
          >
            <Radio className="h-4 w-4" /> Phòng thi
          </button>
          <button
            type="button"
            disabled={selectedQuestions.length === 0}
            onClick={() => onSendToScorm(activeVariant?.questions || selectedQuestions, examTitle)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[14px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-40"
          >
            <FileArchive className="h-4 w-4" /> Xuất SCORM
          </button>
        </div>
      </div>

      {notice && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[15px] font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* TAB 1: QUESTION BANK */}
      {subTab === 'bank' && (
        <div className="flex-1 overflow-auto p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Tìm nội dung câu hỏi, chương, chuyên đề..."
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-[15px]"
            />
            <select value={filterSubject} onChange={(e) => setFilterSubject(e.target.value as typeof filterSubject)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
              <option value="all">Mọi môn</option>
              <option value="math">Toán học</option>
              <option value="physics">Vật lí</option>
              <option value="chemistry">Hóa học</option>
            </select>
            <select value={filterGrade} onChange={(e) => setFilterGrade(e.target.value as typeof filterGrade)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
              <option value="all">Mọi khối</option>
              <option value="10">Lớp 10</option>
              <option value="11">Lớp 11</option>
              <option value="12">Lớp 12</option>
            </select>
            <select value={filterLevel} onChange={(e) => setFilterLevel(e.target.value as typeof filterLevel)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
              <option value="all">Mọi mức độ</option>
              <option value="NB">Nhận biết</option>
              <option value="TH">Thông hiểu</option>
              <option value="VD">Vận dụng</option>
              <option value="VDC">Vận dụng cao</option>
            </select>
            <select value={filterKind} onChange={(e) => setFilterKind(e.target.value as typeof filterKind)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
              <option value="all">Mọi dạng câu</option>
              <option value="mcq">Trắc nghiệm A-D</option>
              <option value="true_false">Đúng / Sai</option>
              <option value="short_answer">Trả lời ngắn</option>
              <option value="essay">Tự luận</option>
            </select>

            <input
              ref={fileImportRef}
              type="file"
              accept=".docx,.tex,.txt"
              onChange={handleFileImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileImportRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" /> Nhập Word / .tex
            </button>
            <button
              type="button"
              onClick={() => setShowImportBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 font-medium text-blue-700 hover:bg-blue-100"
            >
              Dán nhanh câu hỏi
            </button>
            <button
              type="button"
              onClick={handleAddBlankQuestion}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> Thêm câu
            </button>
          </div>

          {showImportBox && (
            <div className="rounded-xl border border-blue-200 bg-white p-4 space-y-2.5">
              <div className="font-bold text-slate-800">
                Dán câu hỏi từ Word, clipboard hoặc mã LaTeX <code>ex_test</code>
              </div>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={6}
                placeholder={'Câu 1. Tính đạo hàm của hàm số $y = x^3 - 3x$.\nA. $3x^2 - 3$\nB. $3x^2 + 3$\nC. $x^2 - 3$\nD. $3x - 3$\nĐáp án: A'}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-[14px]"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowImportBox(false)} className="rounded-lg border border-slate-300 px-3 py-1.5">
                  Đóng
                </button>
                <button type="button" onClick={handleImportRawText} className="rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700">
                  Trích xuất vào Ngân hàng
                </button>
              </div>
            </div>
          )}

          {/* Question Cards */}
          <div className="space-y-2.5">
            {filteredBank.map((item, idx) => {
              const checked = selectedIds.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border bg-white p-3.5 transition ${
                    checked ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => toggleSelect(item.id)}
                      className="mt-1 text-blue-600"
                      title="Chọn câu này vào đề"
                    >
                      {checked ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5 text-slate-400" />}
                    </button>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-700">
                          <span className="text-blue-700">#{idx + 1}</span>
                          <span>{item.subject === 'math' ? 'Toán' : item.subject === 'physics' ? 'Vật lí' : 'Hóa học'} {item.grade || '12'}</span>
                          <span>·</span>
                          <span>{QUESTION_KIND_LABELS[item.kind]}</span>
                          <span>·</span>
                          <span className="text-indigo-700">{COGNITIVE_LEVEL_LABELS[(item.level as CognitiveLevel) || 'TH']}</span>
                          <span>·</span>
                          <span className="text-slate-500">{item.chapter}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestion(item.id)}
                          className="text-slate-400 hover:text-red-600"
                          title="Xóa khỏi ngân hàng"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="text-[15px] text-slate-900">{item.prompt}</p>
                      {item.options.length > 0 && (
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-[14px]">
                          {item.options.map((o) => (
                            <div
                              key={o.id}
                              className={`rounded-lg px-2.5 py-1 ${
                                o.isCorrect ? 'bg-emerald-50 font-semibold text-emerald-900' : 'bg-slate-50 text-slate-700'
                              }`}
                            >
                              {o.label}. {o.content} {o.isCorrect ? '(Đúng)' : ''}
                            </div>
                          ))}
                        </div>
                      )}
                      {item.shortAnswer && (
                        <div className="text-[14px] font-semibold text-emerald-800">
                          Đáp số chuẩn: {item.shortAnswer}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: EXAM MATRIX & SPECIFICATION TABLE */}
      {subTab === 'matrix' && (
        <div className="flex-1 overflow-auto p-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900">
                  Ma trận & Bảng đặc tả đề kiểm tra (GDPT 2018)
                </h3>
                <p className="text-[14px] text-slate-600">
                  Khai báo số câu theo mức độ nhận thức (NB, TH, VD, VDC), hệ thống tự động rút câu hỏi phù hợp từ Ngân hàng.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setMatrixRows((prev) => [
                      ...prev,
                      {
                        id: `mr_${Date.now().toString(36)}`,
                        topic: 'Tất cả',
                        kind: 'mcq',
                        nbCount: 1,
                        thCount: 1,
                        vdCount: 0,
                        vdcCount: 0,
                        pointsPerQuestion: 0.25,
                        learningOutcome: 'Yêu cầu cần đạt mới.',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-4 w-4" /> Thêm dòng ma trận
                </button>
                <button
                  type="button"
                  onClick={handleBuildFromMatrix}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
                >
                  <Table2 className="h-4 w-4" /> Sinh đề từ Ma trận
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr className="bg-slate-100 text-left text-slate-700">
                    <th className="border border-slate-200 p-2">Chủ đề / Chương</th>
                    <th className="border border-slate-200 p-2">Dạng câu</th>
                    <th className="border border-slate-200 p-2 w-16 text-center">NB</th>
                    <th className="border border-slate-200 p-2 w-16 text-center">TH</th>
                    <th className="border border-slate-200 p-2 w-16 text-center">VD</th>
                    <th className="border border-slate-200 p-2 w-16 text-center">VDC</th>
                    <th className="border border-slate-200 p-2 w-20 text-center">Điểm/câu</th>
                    <th className="border border-slate-200 p-2">Yêu cầu cần đạt (Đặc tả)</th>
                    <th className="border border-slate-200 p-2 w-12" />
                  </tr>
                </thead>
                <tbody>
                  {matrixRows.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="border border-slate-200 p-1.5">
                        <input
                          type="text"
                          value={row.topic}
                          onChange={(e) =>
                            setMatrixRows((rs) => rs.map((r, i) => (i === idx ? { ...r, topic: e.target.value } : r)))
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1"
                        />
                      </td>
                      <td className="border border-slate-200 p-1.5">
                        <select
                          value={row.kind}
                          onChange={(e) =>
                            setMatrixRows((rs) =>
                              rs.map((r, i) => (i === idx ? { ...r, kind: e.target.value as StudioQuestionKind } : r))
                            )
                          }
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                        >
                          <option value="mcq">Trắc nghiệm A-D</option>
                          <option value="true_false">Đúng / Sai</option>
                          <option value="short_answer">Trả lời ngắn</option>
                          <option value="essay">Tự luận</option>
                        </select>
                      </td>
                      {(['nbCount', 'thCount', 'vdCount', 'vdcCount'] as const).map((key) => (
                        <td key={key} className="border border-slate-200 p-1.5">
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={row[key]}
                            onChange={(e) =>
                              setMatrixRows((rs) =>
                                rs.map((r, i) => (i === idx ? { ...r, [key]: Math.max(0, Number(e.target.value) || 0) } : r))
                              )
                            }
                            className="w-full rounded border border-slate-300 px-1.5 py-1 text-center"
                          />
                        </td>
                      ))}
                      <td className="border border-slate-200 p-1.5">
                        <input
                          type="number"
                          step={0.25}
                          min={0.25}
                          value={row.pointsPerQuestion}
                          onChange={(e) =>
                            setMatrixRows((rs) =>
                              rs.map((r, i) => (i === idx ? { ...r, pointsPerQuestion: Number(e.target.value) || 0.25 } : r))
                            )
                          }
                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-center"
                        />
                      </td>
                      <td className="border border-slate-200 p-1.5">
                        <input
                          type="text"
                          value={row.learningOutcome}
                          onChange={(e) =>
                            setMatrixRows((rs) =>
                              rs.map((r, i) => (i === idx ? { ...r, learningOutcome: e.target.value } : r))
                            )
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1"
                        />
                      </td>
                      <td className="border border-slate-200 p-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => setMatrixRows((rs) => rs.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SEEDED EXAM MIXER & MASTER ANSWER KEY */}
      {subTab === 'mixer' && (
        <div className="flex-1 overflow-auto p-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-[17px] font-bold text-slate-900">
              Trộn đề cố định hạt giống (Seed) theo Mã đề hoặc Số báo danh (SBD)
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-[14.5px]">
              <div>
                <label className="block font-semibold text-slate-700">Tên kỳ kiểm tra / bộ đề</label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Danh sách Mã đề hoặc SBD (ngăn cách dấu phẩy)</label>
                <input
                  type="text"
                  value={examCodesText}
                  onChange={(e) => setExamCodesText(e.target.value)}
                  placeholder="101, 102, 103, 104 hoặc SBD01, SBD02"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Hạt giống trộn (Seed tái lập)</label>
                <input
                  type="text"
                  value={mixSeed}
                  onChange={(e) => setMixSeed(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-[14.5px]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                    className="h-4 w-4 text-blue-600"
                  />
                  <span>Hoán vị thứ tự câu hỏi trong từng phần</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleOptions}
                    onChange={(e) => setShuffleOptions(e.target.checked)}
                    className="h-4 w-4 text-blue-600"
                  />
                  <span>Hoán vị phương án A, B, C, D (giữ nguyên câu hỏi chùm & hình vẽ)</span>
                </label>
              </div>
              <button
                type="button"
                onClick={handleMixExams}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700"
              >
                <Shuffle className="h-4 w-4" /> Trộn đề ngay ({selectedQuestions.length} câu)
              </button>
            </div>
          </div>

          {mixedVariants.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Left: Individual Exam Code Preview & Export */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {mixedVariants.map((v, i) => (
                      <button
                        key={v.examCode}
                        type="button"
                        onClick={() => setActiveVariantIdx(i)}
                        className={`rounded-lg border px-3 py-1 text-[14px] font-bold ${
                          i === activeVariantIdx
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        Mã {v.examCode}
                      </button>
                    ))}
                  </div>
                  {activeVariant && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenLatexInStudio(activeVariant.latexSource, `${examTitle} - Mã ${activeVariant.examCode}`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-50 border border-blue-300 px-2.5 py-1 text-[14px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <Code2 className="h-4 w-4" /> Biên dịch PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportVariantDocx(activeVariant)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[14px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-4 w-4" /> Word (.docx)
                      </button>
                    </div>
                  )}
                </div>

                {activeVariant && (
                  <div className="max-h-[420px] space-y-2.5 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[14.5px]">
                    {activeVariant.questions.map((q, idx) => (
                      <div key={`${activeVariant.examCode}_${idx}`} className="rounded-lg bg-white p-2.5 border border-slate-200">
                        <div className="font-bold text-slate-900">Câu {idx + 1}. {q.prompt}</div>
                        {q.options.length > 0 && (
                          <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2 text-[14px]">
                            {q.options.map((o) => (
                              <div key={o.id} className={o.isCorrect ? 'font-semibold text-emerald-700' : 'text-slate-700'}>
                                {o.label}. {o.content}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right: Master Answer Key Table across all exam codes */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900">Bảng đáp án tổng hợp tất cả mã đề</h4>
                  <button
                    type="button"
                    onClick={handleDownloadAnswerCsv}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-[14px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Download className="h-4 w-4" /> Xuất bảng đáp án (.csv)
                  </button>
                </div>
                <div className="max-h-[420px] overflow-auto">
                  <table className="w-full border-collapse text-[14px]">
                    <thead>
                      <tr className="bg-slate-100">
                        {masterAnswerTable.headers.map((h) => (
                          <th key={h} className="border border-slate-200 px-2.5 py-1.5 text-left font-bold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {masterAnswerTable.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`border border-slate-200 px-2.5 py-1.5 ${
                                cIdx === 0 ? 'font-semibold text-slate-700' : 'font-mono font-bold text-blue-700'
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default QuestionBankWorkspace;

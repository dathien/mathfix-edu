import React, { useMemo, useState } from 'react';
import {
  Package,
  Download,
  FileCode2,
  CheckCircle2,
  BookOpen,
  ClipboardCheck,
  Gamepad2,
  Box,
  Sparkles,
} from 'lucide-react';
import type { StudioQuestionItem } from '../../engine/exTestParser';
import {
  buildScormManifestXml,
  exportScormPackageZip,
  ScormContentMode,
  ScormStandard,
} from '../../engine/scormExporter';
import type { Geometry3DSolidType } from '../../engine/figureTypes';

interface ScormExportWorkspaceProps {
  questions: StudioQuestionItem[];
  examTitle: string;
  onNotify?: (message: string) => void;
}

const MODE_OPTIONS: Array<{
  id: ScormContentMode;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'lesson',
    label: 'Bài học tương tác',
    desc: 'Hiển thị công thức chuẩn, lời giải và ghi nhận hoàn thành lên LMS.',
    icon: BookOpen,
  },
  {
    id: 'practice',
    label: 'Luyện tập phản hồi',
    desc: 'Chấm đáp án ngay sau khi chọn và hiển thị hướng dẫn giải chi tiết.',
    icon: Sparkles,
  },
  {
    id: 'exam',
    label: 'Kiểm tra tính giờ',
    desc: 'Đồng hồ đếm ngược, tự động nộp bài và đồng bộ điểm chuẩn SCORM.',
    icon: ClipboardCheck,
  },
  {
    id: 'game',
    label: 'Trò chơi tốc độ',
    desc: 'Trải nghiệm trắc nghiệm có đồng hồ tính giờ và ghi điểm hoàn thành.',
    icon: Gamepad2,
  },
  {
    id: 'figure_3d',
    label: 'Hình học 3D tương tác',
    desc: 'Nhúng mô hình 3D xoay trực tiếp bằng chuột/cảm ứng hoàn toàn offline.',
    icon: Box,
  },
];

const SOLID_CHOICES: Array<{ id: Geometry3DSolidType; label: string }> = [
  { id: 'square_pyramid', label: 'Hình chóp tứ giác đều S.ABCD' },
  { id: 'regular_triangular_pyramid', label: 'Hình chóp tam giác đều S.ABC' },
  { id: 'cube', label: 'Hình lập phương ABCD.A\'B\'C\'D\'' },
  { id: 'triangular_prism', label: 'Hình lăng trụ đứng tam giác' },
  { id: 'cylinder', label: 'Hình trụ tròn xoay' },
  { id: 'cone', label: 'Hình nón tròn xoay' },
  { id: 'sphere', label: 'Mặt cầu tâm O bán kính R' },
  { id: 'oxyz_axes', label: 'Hệ trục tọa độ Oxyz' },
];

export const ScormExportWorkspace: React.FC<ScormExportWorkspaceProps> = ({
  questions,
  examTitle,
  onNotify,
}) => {
  const [title, setTitle] = useState(examTitle || 'Học liệu tương tác MathFix EDU Studio');
  const [subject, setSubject] = useState<'math' | 'physics' | 'chemistry'>('math');
  const [standard, setStandard] = useState<ScormStandard>('1.2');
  const [mode, setMode] = useState<ScormContentMode>('exam');
  const [passingScorePercent, setPassingScorePercent] = useState(50);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [figure3dSolidType, setFigure3dSolidType] =
    useState<Geometry3DSolidType>('square_pyramid');
  const [exporting, setExporting] = useState(false);
  const [lastExportInfo, setLastExportInfo] = useState<{
    fileName: string;
    sizeKb: number;
    standard: ScormStandard;
  } | null>(null);
  const [showManifest, setShowManifest] = useState(true);

  const previewManifest = useMemo(
    () =>
      buildScormManifestXml({
        identifier: `MATHFIX_SCORM_${standard.replace('.', '_')}`,
        title,
        standard,
        passingScorePercent,
      }),
    [title, standard, passingScorePercent]
  );

  const handleExportZip = async () => {
    setExporting(true);
    try {
      const result = await exportScormPackageZip({
        title: title.trim() || 'Học liệu MathFix EDU Studio',
        subject,
        standard,
        mode,
        passingScorePercent,
        durationMinutes,
        questions,
        figure3dSolidType,
      });

      const blob = new Blob([result.zipBytes.buffer as ArrayBuffer], {
        type: 'application/zip',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setLastExportInfo({
        fileName: result.fileName,
        sizeKb: Math.max(1, Math.round(result.zipBytes.byteLength / 1024)),
        standard,
      });
      onNotify?.(`Đã xuất gói SCORM ${standard}: ${result.fileName}`);
    } catch (err) {
      onNotify?.(
        `Không thể đóng gói SCORM: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5 text-[15px]">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2.5">
            <Package className="w-6 h-6 text-blue-700 shrink-0" />
            Xuất học liệu chuẩn SCORM 1.2 &amp; SCORM 2004
          </h2>
          <p className="text-slate-600 mt-1">
            Đóng gói tệp ZIP khép kín gồm <code className="font-mono text-slate-800">imsmanifest.xml</code> và{' '}
            <code className="font-mono text-slate-800">index.html</code> nhúng sẵn công thức SVG, chạy 100% offline không cần CDN.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportZip}
          disabled={exporting}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-semibold whitespace-nowrap cursor-pointer transition-colors"
        >
          <Download className="w-5 h-5" />
          {exporting ? 'Đang đóng gói ZIP...' : `Tải gói SCORM ${standard} (.zip)`}
        </button>
      </div>

      {lastExportInfo && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-center gap-3 text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          <div>
            Đã tạo thành công gói <strong>{lastExportInfo.fileName}</strong> ({lastExportInfo.sizeKb} KB · SCORM{' '}
            {lastExportInfo.standard}). Gói tương thích chuẩn LMS SCORM phổ biến (Moodle, Canvas, Blackboard và các LMS hỗ trợ SCORM {lastExportInfo.standard}).
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left configuration */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">1. Cấu hình gói SCORM</h3>

            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                Tiêu đề học liệu / bài kiểm tra
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px] focus:outline-none focus:ring-2 focus:ring-blue-600"
                placeholder="VD: Kiểm tra chương I - Ứng dụng đạo hàm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1.5">Chuẩn SCORM</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['1.2', '2004'] as ScormStandard[]).map((std) => (
                    <button
                      key={std}
                      type="button"
                      onClick={() => setStandard(std)}
                      className={`py-2.5 px-3 rounded-lg border font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        standard === std
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      SCORM {std}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1.5">Môn học</label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value as 'math' | 'physics' | 'chemistry')}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg bg-white text-[15px]"
                >
                  <option value="math">Toán học</option>
                  <option value="physics">Vật lí</option>
                  <option value="chemistry">Hóa học</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1.5">
                  Ngưỡng đạt chuẩn ({passingScorePercent}%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={passingScorePercent}
                  onChange={(e) =>
                    setPassingScorePercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                  }
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1.5">
                  Thời gian làm bài (phút)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) =>
                    setDurationMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 15)))
                  }
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-[15px]"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">2. Chế độ nội dung học liệu</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MODE_OPTIONS.map((item) => {
                const Icon = item.icon;
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-700 bg-blue-50/70'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      <Icon className={`w-5 h-5 ${active ? 'text-blue-700' : 'text-slate-600'}`} />
                      {item.label}
                    </div>
                    <p className="text-slate-600 text-[14px] mt-1 leading-snug">{item.desc}</p>
                  </button>
                );
              })}
            </div>

            {mode === 'figure_3d' && (
              <div className="pt-2">
                <label className="block font-medium text-slate-700 mb-1.5">
                  Chọn khối hình học 3D nhúng vào gói SCORM
                </label>
                <select
                  value={figure3dSolidType}
                  onChange={(e) => setFigure3dSolidType(e.target.value as Geometry3DSolidType)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg bg-white text-[15px]"
                >
                  {SOLID_CHOICES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Right summary & manifest preview */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900">Thông tin dữ liệu đóng gói</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-600 text-[14px]">Số câu hỏi hiện tại</div>
                <div className="text-2xl font-bold text-slate-900 mt-0.5">{questions.length}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-600 text-[14px]">Tài nguyên ngoài</div>
                <div className="text-2xl font-bold text-emerald-700 mt-0.5">0 CDN</div>
              </div>
            </div>
            <ul className="space-y-1.5 text-slate-700 list-disc pl-5 pt-1">
              <li>
                Đồng bộ đầy đủ điểm số, trạng thái hoàn thành, thời lượng học và từng câu tương tác ({standard === '1.2' ? 'API.LMSInitialize / LMSSetValue' : 'API_1484_11.Initialize / SetValue'}).
              </li>
              <li>Công thức Toán – Lí – Hóa và hình TikZ được biên dịch sẵn thành SVG sắc nét.</li>
              <li>Vẫn chạy trực tiếp khi mở <code className="font-mono">index.html</code> trên máy tính không cần LMS.</li>
            </ul>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <span className="font-semibold text-slate-900 flex items-center gap-2">
                <FileCode2 className="w-5 h-5 text-blue-700" />
                Xem trước imsmanifest.xml
              </span>
              <button
                type="button"
                onClick={() => setShowManifest((v) => !v)}
                className="text-blue-700 font-medium cursor-pointer"
              >
                {showManifest ? 'Thu gọn' : 'Mở rộng'}
              </button>
            </div>
            {showManifest && (
              <pre className="p-4 text-[13px] leading-relaxed font-mono bg-slate-950 text-slate-100 overflow-x-auto max-h-[360px]">
                {previewManifest}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ScormExportWorkspace;

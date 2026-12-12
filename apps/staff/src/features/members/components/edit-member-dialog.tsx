"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Edit3,
  AlertCircle,
  CheckCircle2,
  Camera,
  Upload,
  Trash2,
  User,
  Barcode,
} from "lucide-react";
import { membersApi } from "../api";
import type { Member } from "@gym/contracts";

interface EditMemberDialogProps {
  member: Member;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updated: Member) => void;
}

export function EditMemberDialog({ member, isOpen, onClose, onSuccess }: EditMemberDialogProps) {
  const [name, setName] = useState(member.name);
  const [phone, setPhone] = useState(member.phone);
  const [email, setEmail] = useState(member.email || "");
  const [gender, setGender] = useState<"MALE" | "FEMALE">(member.gender === "FEMALE" ? "FEMALE" : "MALE");
  const [birthDate, setBirthDate] = useState(member.birthDate ? member.birthDate.slice(0, 10) : "");
  const [code, setCode] = useState(member.code || "");
  const [notes, setNotes] = useState(member.notes || "");
  const [photoUrl, setPhotoUrl] = useState<string | null>((member as any).photoUrl || null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(member.name);
      setPhone(member.phone);
      setEmail(member.email || "");
      setGender(member.gender === "FEMALE" ? "FEMALE" : "MALE");
      setBirthDate(member.birthDate ? member.birthDate.slice(0, 10) : "");
      setCode(member.code || "");
      setNotes(member.notes || "");
      setPhotoUrl((member as any).photoUrl || null);
      setError(null);
    }
  }, [isOpen, member]);

  // Live Camera states
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Stop camera stream helper
  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraOpen(false);
    setCameraError(null);
  };

  // Start live camera stream
  const startCamera = async () => {
    setCameraError(null);
    setIsCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 480 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
    } catch (err: any) {
      console.error("Camera access error:", err);
      setCameraError("تعذر الوصول إلى الكاميرا. يرجى التأكد من توصيل الكاميرا ومنح الإذن بالمتصفح.");
    }
  };

  // Capture current frame from webcam
  const capturePhoto = () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      const canvas = document.createElement("canvas");
      const dim = Math.min(video.videoWidth || 400, video.videoHeight || 400);
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const startX = ((video.videoWidth || 400) - dim) / 2;
        const startY = ((video.videoHeight || 400) - dim) / 2;
        ctx.drawImage(video, startX, startY, dim, dim, 0, 0, dim, dim);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        setPhotoUrl(dataUrl);
      }
    } catch (err) {
      console.error("Photo capture failed:", err);
    }
    stopCamera();
  };

  // Handle image upload from file picker
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("الملف المختار ليس صورة صالحة");
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 400;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0, width, height);
        setPhotoUrl(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Cleanup camera tracks on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("الاسم مطلوب");
      return;
    }
    if (!phone.trim()) {
      setError("رقم الهاتف مطلوب");
      return;
    }
    if (!code.trim()) {
      setError("كود العضو / الباركود مطلوب");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const updated = await membersApi.updateMember(member.id, {
        code: code.trim(),
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        gender,
        birthDate: birthDate || undefined,
        notes: notes.trim() || undefined,
        photoUrl: photoUrl !== undefined ? photoUrl : null,
      });

      stopCamera();
      onSuccess(updated);
      onClose();
    } catch (err: any) {
      if (err?.code === "CODE_EXISTS") {
        setError("كود العضو / الباركود مستخدم بالفعل لعضو آخر");
      } else if (err?.code === "PHONE_EXISTS") {
        setError("رقم الموبايل مسجل بالفعل لعضو آخر");
      } else {
        setError(err?.message || "حدث خطأ أثناء تعديل البيانات");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
      <div
        className="relative w-full max-w-lg my-auto max-h-[92vh] bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden flex flex-col"
        dir="rtl"
      >
        <div className="p-4 sm:p-5 border-b border-gray-100 bg-gray-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gray-900 text-white flex items-center justify-center font-bold">
              <Edit3 className="h-5 w-5 text-[#C6F24E]" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">تعديل بيانات العضو</h2>
              <p className="text-xs text-gray-500">كود العضو: {member.code}</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Member Photo Section */}
            <div className="p-4 bg-gray-50/80 border border-gray-200 rounded-2xl">
              <label className="block text-xs font-bold text-gray-800 mb-2.5">
                صورة العضو (التقاط فوري أو رفع ملف جديد)
              </label>

              {isCameraOpen ? (
                <div className="space-y-3">
                  <div className="relative rounded-2xl overflow-hidden bg-black aspect-video sm:aspect-square max-h-56 flex items-center justify-center border-2 border-[#C6F24E]">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    {cameraError && (
                      <div className="absolute inset-0 p-4 bg-black/80 flex items-center justify-center text-center text-xs text-red-300">
                        {cameraError}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={capturePhoto}
                      className="flex-1 py-2 px-4 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03f] text-[#14181F] text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                    >
                      <Camera className="h-4 w-4" />
                      <span>التقاط الصورة الآن</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="py-2 px-3 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-4">
                  <div className="relative h-20 w-20 rounded-2xl overflow-hidden border-2 border-gray-200 bg-white flex items-center justify-center shadow-inner shrink-0">
                    {photoUrl ? (
                      <img
                        src={photoUrl}
                        alt="صورة العضو"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="h-10 w-10 text-gray-300" />
                    )}
                  </div>

                  <div className="flex flex-col gap-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="py-2 px-3 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5 text-[#C6F24E]" />
                        <span>التقاط بالكاميرا</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="py-2 px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 text-gray-500" />
                        <span>{photoUrl ? "تغيير الصورة" : "رفع صورة"}</span>
                      </button>

                      {photoUrl && (
                        <button
                          type="button"
                          onClick={() => setPhotoUrl(null)}
                          className="p-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition-colors cursor-pointer"
                          title="حذف الصورة"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400">
                      تظهر صورة العضو في بانر شاشة الدخول فور مسح الباركود للتحقق من هوية المشترك.
                    </p>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  الاسم بالكامل <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  رقم الموبايل <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">النوع / الجنس</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGender("MALE")}
                    className={`py-2 px-3 rounded-xl border text-sm font-medium transition-colors ${
                      gender === "MALE"
                        ? "border-black bg-gray-900 text-white"
                        : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    ذكر
                  </button>
                  <button
                    type="button"
                    onClick={() => setGender("FEMALE")}
                    className={`py-2 px-3 rounded-xl border text-sm font-medium transition-colors ${
                      gender === "FEMALE"
                        ? "border-black bg-gray-900 text-white"
                        : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    أنثى
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">تاريخ الميلاد</label>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  كود العضو / الباركود <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <Barcode className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="أدخل أو امسح الباركود الجديد"
                    className="w-full ps-9 pe-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                    required
                  />
                </div>
                <p className="text-[11px] text-gray-400 mt-1">يمكنك كتابة كود جديد أو مسح كارت باركود بديل للعضو</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">الملاحظات</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
              />
            </div>
          </div>

          <div className="p-4 sm:p-5 border-t border-gray-100 flex items-center justify-end gap-3 bg-white shrink-0">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-gray-900 hover:bg-black text-white text-sm font-bold shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <span>جاري الحفظ...</span>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#C6F24E]" />
                  <span>حفظ التعديلات</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

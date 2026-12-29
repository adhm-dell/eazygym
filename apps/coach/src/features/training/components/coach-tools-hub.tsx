"use client";

import React, { useState, useEffect } from "react";
import { Sparkles, Calculator, Utensils, BookMarked } from "lucide-react";
import type { AiCoachingMode } from "@gym/contracts";
import type { Trainee } from "../../trainees/api";
import { AiPlanChatPanel } from "./ai-plan-chat-panel";
import { SavedPlansLibrary } from "./saved-plans-library";
import {
  BmrCalculatorCard,
  type BmrTransferPayload,
} from "./bmr-calculator-card";
import { MacrosCalculatorCard } from "./macros-calculator-card";

export type CoachToolTab = "ai" | "library" | "bmr" | "macros";

interface CoachToolsHubProps {
  trainees: Trainee[];
  initialMemberId?: string | null;
  initialSubTool?: CoachToolTab;
  onPlanSaved?: (msg: string) => void;
}

export function CoachToolsHub({
  trainees,
  initialMemberId,
  initialSubTool = "ai",
  onPlanSaved,
}: CoachToolsHubProps) {
  const [activeTool, setActiveTool] = useState<CoachToolTab>(initialSubTool);
  const [bmrTransfer, setBmrTransfer] = useState<BmrTransferPayload | null>(
    null,
  );
  const [aiMemberId, setAiMemberId] = useState<string | null>(
    initialMemberId || null,
  );
  const [aiInitialMode, setAiInitialMode] = useState<AiCoachingMode>("BOTH");
  const [aiPrefillPrompt, setAiPrefillPrompt] = useState<string>("");

  useEffect(() => {
    if (initialMemberId) {
      setAiMemberId(initialMemberId);
    }
  }, [initialMemberId]);

  useEffect(() => {
    if (initialSubTool) {
      setActiveTool(initialSubTool);
    }
  }, [initialSubTool]);

  return (
    <div className="space-y-3">
      {/* Sub-navigation inside Tools Tab */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-bold shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTool("ai")}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            activeTool === "ai"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F] hover:bg-[#F2F4F1]"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>AI Plan Studio</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool("library")}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            activeTool === "library"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F] hover:bg-[#F2F4F1]"
          }`}
        >
          <BookMarked className="h-3.5 w-3.5 shrink-0" />
          <span>مكتبة الأنظمة</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool("bmr")}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            activeTool === "bmr"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F] hover:bg-[#F2F4F1]"
          }`}
        >
          <Calculator className="h-3.5 w-3.5 shrink-0" />
          <span>حاسبة BMR</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool("macros")}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            activeTool === "macros"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F] hover:bg-[#F2F4F1]"
          }`}
        >
          <Utensils className="h-3.5 w-3.5 shrink-0" />
          <span>الماكروز</span>
        </button>
      </div>

      {/* Tool 1: Interactive AI Chat Plan Builder */}
      {activeTool === "ai" && (
        <AiPlanChatPanel
          trainees={trainees}
          initialMemberId={aiMemberId}
          initialMode={aiInitialMode}
          prefillPrompt={aiPrefillPrompt}
          onPrefillConsumed={() => setAiPrefillPrompt("")}
          onPlanSaved={onPlanSaved}
          onOpenLibrary={() => setActiveTool("library")}
        />
      )}

      {/* Tool 2: Saved Plans Library & Multi-Assign */}
      {activeTool === "library" && (
        <SavedPlansLibrary
          trainees={trainees}
          preselectedMemberId={aiMemberId}
          onAssigned={onPlanSaved}
          onOpenAiWithPrompt={({ mode, prompt, memberId }) => {
            if (memberId !== undefined) setAiMemberId(memberId);
            setAiInitialMode(mode);
            setAiPrefillPrompt(prompt);
            setActiveTool("ai");
          }}
        />
      )}

      {/* Tool 3: BMR & TDEE Calculator */}
      {activeTool === "bmr" && (
        <BmrCalculatorCard
          trainees={trainees}
          initialMemberId={aiMemberId}
          onSendToMacros={(payload) => {
            setBmrTransfer(payload);
            if (payload.memberId) setAiMemberId(payload.memberId);
            setActiveTool("macros");
          }}
        />
      )}

      {/* Tool 4: Macros Calculator */}
      {activeTool === "macros" && (
        <MacrosCalculatorCard
          initialData={bmrTransfer}
          onGenerateWithAi={({ memberId, prompt }) => {
            if (memberId) setAiMemberId(memberId);
            setAiInitialMode("NUTRITION");
            setAiPrefillPrompt(prompt);
            setActiveTool("ai");
          }}
        />
      )}
    </div>
  );
}

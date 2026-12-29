-- AlterTable
ALTER TABLE "WorkoutDayExercise" ADD COLUMN     "muscleGroupId" TEXT;

-- CreateTable
CREATE TABLE "MuscleGroup" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "bodyRegion" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minWeeklySets" INTEGER NOT NULL DEFAULT 8,
    "maxWeeklySets" INTEGER NOT NULL DEFAULT 20,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "MuscleGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MuscleGroup_code_key" ON "MuscleGroup"("code");

-- CreateIndex
CREATE INDEX "MuscleGroup_isActive_sortOrder_idx" ON "MuscleGroup"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "WorkoutDayExercise_muscleGroupId_idx" ON "WorkoutDayExercise"("muscleGroupId");

-- AddForeignKey
ALTER TABLE "WorkoutDayExercise" ADD CONSTRAINT "WorkoutDayExercise_muscleGroupId_fkey" FOREIGN KEY ("muscleGroupId") REFERENCES "MuscleGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed canonical primary muscle groups (idempotent)
INSERT INTO "MuscleGroup" ("id", "code", "nameEn", "nameAr", "bodyRegion", "aliases", "minWeeklySets", "maxWeeklySets", "sortOrder", "isActive")
VALUES
  ('mg_chest',      'CHEST',      'Chest',      'الصدر',            'UPPER', ARRAY['chest','pec','pecs','pectorals','pectoralis','upper chest','lower chest','mid chest','bench','fly','صدر','الصدر','صدر علوي','صدر سفلي','صدر اوسط','بنش','تفتيح'], 10, 20, 1,  true),
  ('mg_back',       'BACK',       'Back',       'الظهر',            'UPPER', ARRAY['back','lats','lat','latissimus','rhomboids','upper back','mid back','lower back','erector','row','pulldown','pull up','pull-up','chin up','ظهر','الظهر','ظهر عريض','مجنص','لاتس','سحب','تجديف','عقله','قطنيه'], 10, 20, 2,  true),
  ('mg_shoulders',  'SHOULDERS',  'Shoulders',  'الكتف',            'UPPER', ARRAY['shoulder','shoulders','delt','delts','deltoid','deltoids','front delt','side delt','lateral delt','rear delt','posterior delt','anterior delt','overhead press','lateral raise','كتف','الكتف','اكتاف','كتف امامي','كتف جانبي','كتف خلفي','رفرفه','ضغط كتف'], 10, 20, 3,  true),
  ('mg_traps',      'TRAPS',      'Traps',      'الترابيس',         'UPPER', ARRAY['trap','traps','trapezius','shrug','shrugs','ترابيس','الترابيس','شراجز'], 6, 14, 4,  true),
  ('mg_biceps',     'BICEPS',     'Biceps',     'البايسبس',         'UPPER', ARRAY['bicep','biceps','brachialis','curl','hammer curl','preacher','باي','الباي','بايسبس','البايسبس','ذراع امامي','كيرل','هامر'], 8, 16, 5,  true),
  ('mg_triceps',    'TRICEPS',    'Triceps',    'الترايسبس',        'UPPER', ARRAY['tricep','triceps','pushdown','skullcrusher','skull crusher','dip','tricep extension','تراي','التراي','ترايسبس','الترايسبس','ذراع خلفي','تبديل ترايسبس','فرنساوي'], 8, 16, 6,  true),
  ('mg_forearms',   'FOREARMS',   'Forearms',   'السواعد',          'UPPER', ARRAY['forearm','forearms','wrist','grip','brachioradialis','ساعد','الساعد','سواعد','السواعد','ريست','قبضه'], 4, 12, 7,  true),
  ('mg_quads',      'QUADS',      'Quads',      'الرجل الأمامية',   'LOWER', ARRAY['quad','quads','quadriceps','thigh','front thigh','squat','leg press','leg extension','hack squat','lunge','bulgarian','اماميات','الاماميات','رجل اماميه','الرجل الاماميه','فخذ امامي','سكوات','ليج بريس','رفرفه امامي'], 10, 20, 8,  true),
  ('mg_hamstrings', 'HAMSTRINGS', 'Hamstrings', 'الرجل الخلفية',    'LOWER', ARRAY['hamstring','hamstrings','leg curl','rdl','romanian deadlift','stiff leg','خلفيات','الخلفيات','رجل خلفيه','الرجل الخلفيه','فخذ خلفي','ليج كيرل','رومانيان'], 8, 16, 9,  true),
  ('mg_glutes',     'GLUTES',     'Glutes',     'الجلوتس والألوية', 'LOWER', ARRAY['glute','glutes','gluteus','hip thrust','kickback','abductor','جلوتس','الجلوتس','الويه','الالويه','مؤخره','هيب ثراست'], 8, 16, 10, true),
  ('mg_calves',     'CALVES',     'Calves',     'السمانة',          'LOWER', ARRAY['calf','calves','gastrocnemius','soleus','calf raise','سمانه','السمانه','بطة الرجل','بطه'], 8, 16, 11, true),
  ('mg_abs',        'ABS',        'Abs & Core', 'البطن والكور',     'CORE',  ARRAY['ab','abs','core','abdominal','abdominals','oblique','obliques','plank','crunch','leg raise','بطن','البطن','كور','الكور','خواصر','معده','بلانك','كرانش'], 6, 16, 12, true)
ON CONFLICT ("code") DO NOTHING;

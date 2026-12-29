-- Upgrade MuscleGroup catalog to complete canonical anatomical muscle groups (Arabic + English)
-- Detach any exercises pointing to legacy generic BACK / SHOULDERS so they re-map to specific LATS / UPPER_BACK / FRONT_DELT / SIDE_DELT / REAR_DELT
UPDATE "WorkoutDayExercise"
SET "muscleGroupId" = NULL
WHERE "muscleGroupId" IN ('mg_back', 'mg_shoulders');

DELETE FROM "MuscleGroup"
WHERE "id" IN ('mg_back', 'mg_shoulders');

INSERT INTO "MuscleGroup" ("id", "code", "nameEn", "nameAr", "bodyRegion", "aliases", "minWeeklySets", "maxWeeklySets", "sortOrder", "isActive")
VALUES
  ('mg_chest',      'CHEST',      'Chest',      'الصدر',                  'UPPER', ARRAY['chest','pec','pecs','pectorals','pectoralis','upper chest','lower chest','mid chest','bench','fly','chest press','صدر','الصدر','صدر علوي','الصدر العلوي','صدر سفلي','صدر اوسط','بنش','تفتيح'], 10, 20, 1,  true),
  ('mg_lats',       'LATS',       'Lats',       'اللاتس / الظهر العريض',   'UPPER', ARRAY['lats','lat','latissimus','latissimus dorsi','pulldown','lat pulldown','pull up','pull-up','chin up','pullover','اللاتس','لاتس','ظهر عريض','الظهر العريض','مجنص','سحب عالي','عقله'], 8,  18, 2,  true),
  ('mg_upper_back', 'UPPER_BACK', 'Upper Back', 'أعلى ووسط الظهر',        'UPPER', ARRAY['upper back','mid back','rhomboids','middle traps','back','seated row','cable row','barbell row','t-bar','chest supported row','اعلي الظهر','اعلى الظهر','وسط الظهر','ظهر علوي','تجديف','سحب ارضي','ظهر','الظهر'], 8,  16, 3,  true),
  ('mg_lower_back', 'LOWER_BACK', 'Lower Back', 'أسفل الظهر / القطنية',    'CORE',  ARRAY['lower back','erector','erector spinae','hyperextension','back extension','good morning','اسفل الظهر','القطنيه','قطنيه','ظهر سفلي'], 4,  10, 4,  true),
  ('mg_front_delt', 'FRONT_DELT', 'Front Delts','الكتف الأمامي',          'UPPER', ARRAY['front delt','front delts','anterior delt','anterior deltoid','overhead press','shoulder press','military press','arnold press','front raise','كتف امامي','الكتف الامامي','ضغط كتف','كتف'], 4,  12, 5,  true),
  ('mg_side_delt',  'SIDE_DELT',  'Side Delts', 'الكتف الجانبي',          'UPPER', ARRAY['side delt','side delts','lateral delt','lateral deltoid','lateral raise','medial delt','delts','shoulders','كتف جانبي','الكتف الجانبي','رفرفه جانبيه','رفرفه جانبي','رفرفه','اكتاف'], 8,  20, 6,  true),
  ('mg_rear_delt',  'REAR_DELT',  'Rear Delts', 'الكتف الخلفي',           'UPPER', ARRAY['rear delt','rear delts','posterior delt','posterior deltoid','reverse fly','reverse pec deck','face pull','كتف خلفي','الكتف الخلفي','رفرفه خلفيه','فيس بول'], 8,  16, 7,  true),
  ('mg_traps',      'TRAPS',      'Traps',      'الترابيس',               'UPPER', ARRAY['trap','traps','trapezius','upper traps','shrug','shrugs','ترابيس','الترابيس','شراجز'], 6,  14, 8,  true),
  ('mg_biceps',     'BICEPS',     'Biceps',     'البايسبس',               'UPPER', ARRAY['bicep','biceps','brachialis','curl','bicep curl','hammer curl','preacher curl','incline curl','باي','الباي','بايسبس','البايسبس','ذراع امامي','كيرل','هامر'], 8,  16, 9,  true),
  ('mg_triceps',    'TRICEPS',    'Triceps',    'الترايسبس',              'UPPER', ARRAY['tricep','triceps','pushdown','skullcrusher','skull crusher','overhead extension','tricep extension','dips','تراي','التراي','ترايسبس','الترايسبس','ذراع خلفي','تبديل ترايسبس','فرنساوي'], 8,  16, 10, true),
  ('mg_forearms',   'FOREARMS',   'Forearms',   'السواعد',                'UPPER', ARRAY['forearm','forearms','wrist','wrist curl','grip','brachioradialis','ساعد','الساعد','سواعد','السواعد','ريست','قبضه'], 4,  12, 11, true),
  ('mg_quads',      'QUADS',      'Quads',      'الرجل الأمامية',         'LOWER', ARRAY['quad','quads','quadriceps','front thigh','squat','leg press','leg extension','hack squat','pendulum squat','lunge','bulgarian','اماميات','الاماميات','رجل اماميه','الرجل الاماميه','فخذ امامي','سكوات','ليج بريس','رفرفه امامي'], 10, 20, 12, true),
  ('mg_hamstrings', 'HAMSTRINGS', 'Hamstrings', 'الرجل الخلفية',          'LOWER', ARRAY['hamstring','hamstrings','leg curl','seated leg curl','lying leg curl','rdl','romanian deadlift','stiff leg','خلفيات','الخلفيات','رجل خلفيه','الرجل الخلفيه','فخذ خلفي','ليج كيرل','رومانيان'], 8,  16, 13, true),
  ('mg_glutes',     'GLUTES',     'Glutes',     'الجلوتس والألوية',       'LOWER', ARRAY['glute','glutes','gluteus','hip thrust','glute bridge','kickback','abductor','جلوتس','الجلوتس','الويه','الالويه','مؤخره','هيب ثراست'], 8,  16, 14, true),
  ('mg_adductors',  'ADDUCTORS',  'Adductors',  'العضلة الضامة',          'LOWER', ARRAY['adductor','adductors','hip adduction','inner thigh','ضامه','الضامه','العضله الضامه','فخذ داخلي'], 4,  12, 15, true),
  ('mg_calves',     'CALVES',     'Calves',     'السمانة',                'LOWER', ARRAY['calf','calves','gastrocnemius','soleus','calf raise','standing calf','seated calf','سمانه','السمانه','بطة الرجل','بطه'], 8,  16, 16, true),
  ('mg_abs',        'ABS',        'Abs & Core', 'البطن والكور',           'CORE',  ARRAY['ab','abs','core','abdominal','abdominals','oblique','obliques','plank','crunch','cable crunch','leg raise','بطن','البطن','كور','الكور','خواصر','معده','بلانك','كرانش'], 6,  16, 17, true)
ON CONFLICT ("code") DO UPDATE SET
  "nameEn" = EXCLUDED."nameEn",
  "nameAr" = EXCLUDED."nameAr",
  "bodyRegion" = EXCLUDED."bodyRegion",
  "aliases" = EXCLUDED."aliases",
  "minWeeklySets" = EXCLUDED."minWeeklySets",
  "maxWeeklySets" = EXCLUDED."maxWeeklySets",
  "sortOrder" = EXCLUDED."sortOrder",
  "isActive" = EXCLUDED."isActive";

-- Add remaining anatomical muscle groups (Abductors, Obliques, Hip Flexors, Neck, Tibialis, Rotator Cuff)
-- and refine aliases on GLUTES & ABS so ABDUCTORS and OBLIQUES match cleanly without overlap

UPDATE "MuscleGroup"
SET "aliases" = ARRAY['glute','glutes','gluteus','gluteus maximus','hip thrust','glute bridge','kickback','جلوتس','الجلوتس','الويه','الالويه','مؤخره','هيب ثراست']
WHERE "code" = 'GLUTES';

UPDATE "MuscleGroup"
SET "aliases" = ARRAY['ab','abs','core','abdominal','abdominals','rectus abdominis','plank','crunch','cable crunch','leg raise','بطن','البطن','كور','الكور','معده','بلانك','كرانش']
WHERE "code" = 'ABS';

INSERT INTO "MuscleGroup" ("id", "code", "nameEn", "nameAr", "bodyRegion", "aliases", "minWeeklySets", "maxWeeklySets", "sortOrder", "isActive")
VALUES
  ('mg_abductors',    'ABDUCTORS',    'Abductors',         'العضلة المبعدة / الفتح', 'LOWER', ARRAY['abductor','abductors','hip abduction','hip abductor','glute medius','gluteus medius','outer thigh','banded walk','clamshell','مبعده','المبعده','فتح','الفتح','ضامه خارجيه','فخذ خارجي','ابداكتور'], 4, 12, 16, true),
  ('mg_obliques',     'OBLIQUES',     'Obliques',          'الجوانب / الخواصر',      'CORE',  ARRAY['oblique','obliques','side plank','woodchopper','cable woodchopper','russian twist','side bend','جوانب','الجوانب','خواصر','الخواصر','اجناب','الاجناب'], 4, 12, 19, true),
  ('mg_hip_flexors',  'HIP_FLEXORS',  'Hip Flexors',       'ثني الحوض',              'LOWER', ARRAY['hip flexor','hip flexors','psoas','iliopsoas','knee drive','psoas march','ثني الحوض','عضلات الحوض','الحوض الامامي'], 4, 10, 20, true),
  ('mg_tibialis',     'TIBIALIS',     'Tibialis Anterior', 'قصبة الرجل الأمامية',    'LOWER', ARRAY['tibialis','tibialis anterior','tib raise','tibialis raise','shin','قصبه','القصبه','قصبة الرجل'], 4, 10, 21, true),
  ('mg_rotator_cuff', 'ROTATOR_CUFF', 'Rotator Cuff',      'الكفة المدورة للكتف',    'UPPER', ARRAY['rotator cuff','external rotation','internal rotation','infraspinatus','supraspinatus','teres minor','cuban press','الكفه المدوره','كفه مدوره','تدوير خارجي','تأهيل الكتف'], 4, 10, 22, true),
  ('mg_neck',         'NECK',         'Neck',              'الرقبة',                 'UPPER', ARRAY['neck','neck curl','neck extension','neck harness','sternocleidomastoid','رقبه','الرقبه'], 4, 10, 23, true)
ON CONFLICT ("code") DO UPDATE SET
  "nameEn" = EXCLUDED."nameEn",
  "nameAr" = EXCLUDED."nameAr",
  "bodyRegion" = EXCLUDED."bodyRegion",
  "aliases" = EXCLUDED."aliases",
  "minWeeklySets" = EXCLUDED."minWeeklySets",
  "maxWeeklySets" = EXCLUDED."maxWeeklySets",
  "sortOrder" = EXCLUDED."sortOrder",
  "isActive" = EXCLUDED."isActive";

-- Cleanly order calves & abs around the new groups
UPDATE "MuscleGroup" SET "sortOrder" = 17 WHERE "code" = 'CALVES';
UPDATE "MuscleGroup" SET "sortOrder" = 18 WHERE "code" = 'ABS';

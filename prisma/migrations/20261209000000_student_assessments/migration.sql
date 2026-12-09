ALTER TABLE "assessment_weights"
ADD COLUMN "daily_test_weight" DECIMAL(5,2) NOT NULL DEFAULT 0;

CREATE TABLE "student_assessments" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "period" VARCHAR(40) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "score" DECIMAL(5,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "student_assessments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_assessments_student_id_subject_id_period_category_label_key"
ON "student_assessments"("student_id", "subject_id", "period", "category", "label");

CREATE INDEX "student_assessments_student_id_subject_id_period_category_idx"
ON "student_assessments"("student_id", "subject_id", "period", "category");

ALTER TABLE "student_assessments"
ADD CONSTRAINT "student_assessments_student_id_fkey"
FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "student_assessments"
ADD CONSTRAINT "student_assessments_subject_id_fkey"
FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Normalized academic schema. Cyclic user/profile references are deferred until COMMIT.
CREATE TABLE app_metadata (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
INSERT INTO app_metadata VALUES ('revision','0');
CREATE TABLE "users" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "login" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "password" TEXT NOT NULL,
  "studentId" TEXT REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED,
  "facultyId" TEXT REFERENCES "faculty"(id) DEFERRABLE INITIALLY DEFERRED,
  "employeeId" TEXT REFERENCES "employees"(id) DEFERRABLE INITIALLY DEFERRED,
  UNIQUE(login),
  CHECK ((role='student' AND studentId IS NOT NULL AND facultyId IS NULL AND employeeId IS NULL) OR (role='faculty' AND facultyId IS NOT NULL AND studentId IS NULL AND employeeId IS NULL) OR (role='affairs' AND employeeId IS NOT NULL AND studentId IS NULL AND facultyId IS NULL))
);
CREATE TRIGGER "rev_users_INSERT" AFTER INSERT ON "users" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_users_UPDATE" AFTER UPDATE ON "users" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_users_DELETE" AFTER DELETE ON "users" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "user_aliases" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "userId" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "alias" TEXT NOT NULL,
  UNIQUE(alias)
);
CREATE TRIGGER "rev_user_aliases_INSERT" AFTER INSERT ON "user_aliases" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_user_aliases_UPDATE" AFTER UPDATE ON "user_aliases" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_user_aliases_DELETE" AFTER DELETE ON "user_aliases" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "students" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "userId" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  UNIQUE(userId)
);
CREATE TRIGGER "rev_students_INSERT" AFTER INSERT ON "students" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_students_UPDATE" AFTER UPDATE ON "students" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_students_DELETE" AFTER DELETE ON "students" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "student_profiles" (
  "id" TEXT PRIMARY KEY NOT NULL REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED,
  "name" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "major" TEXT NOT NULL,
  "entryYear" REAL NOT NULL,
  "academicStatus" TEXT NOT NULL,
  "studyType" TEXT NOT NULL,
  "learningCenter" TEXT NOT NULL,
  UNIQUE(studentId),
  CHECK(academicStatus IN ('Active','Probation','OnLeave'))
);
CREATE TRIGGER "rev_student_profiles_INSERT" AFTER INSERT ON "student_profiles" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_student_profiles_UPDATE" AFTER UPDATE ON "student_profiles" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_student_profiles_DELETE" AFTER DELETE ON "student_profiles" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "student_academics" (
  "id" TEXT PRIMARY KEY NOT NULL REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED,
  "cumulativeGPA" REAL NOT NULL,
  "semesterGPA" REAL NOT NULL,
  "gpaScale" REAL NOT NULL,
  "completedHours" REAL NOT NULL,
  "remainingHours" REAL NOT NULL,
  "totalProgramHours" REAL NOT NULL,
  "completedQualityPoints" REAL NOT NULL,
  CHECK(gpaScale=4 AND completedHours>=0 AND remainingHours>=0 AND completedHours+remainingHours=totalProgramHours),
  CHECK(completedQualityPoints BETWEEN 0 AND completedHours*4),
  CHECK(cumulativeGPA BETWEEN 0 AND 4 AND semesterGPA BETWEEN 0 AND 4),
  CHECK(completedHours=0 OR ABS(cumulativeGPA-completedQualityPoints/completedHours)<0.000001)
);
CREATE TRIGGER "rev_student_academics_INSERT" AFTER INSERT ON "student_academics" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_student_academics_UPDATE" AFTER UPDATE ON "student_academics" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_student_academics_DELETE" AFTER DELETE ON "student_academics" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "faculty" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "userId" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "facultyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "avatarInitials" TEXT NOT NULL,
  "academicTitle" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "college" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  UNIQUE(userId),
  UNIQUE(facultyId)
);
CREATE TRIGGER "rev_faculty_INSERT" AFTER INSERT ON "faculty" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_faculty_UPDATE" AFTER UPDATE ON "faculty" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_faculty_DELETE" AFTER DELETE ON "faculty" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "employees" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "userId" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "employeeId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "avatarInitials" TEXT NOT NULL,
  "center" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  UNIQUE(userId),
  UNIQUE(employeeId)
);
CREATE TRIGGER "rev_employees_INSERT" AFTER INSERT ON "employees" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_employees_UPDATE" AFTER UPDATE ON "employees" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_employees_DELETE" AFTER DELETE ON "employees" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "courses" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "credits" REAL NOT NULL,
  UNIQUE(code),
  CHECK(credits>0)
);
CREATE TRIGGER "rev_courses_INSERT" AFTER INSERT ON "courses" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_courses_UPDATE" AFTER UPDATE ON "courses" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_courses_DELETE" AFTER DELETE ON "courses" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "sections" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "courseId" TEXT REFERENCES "courses"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "facultyId" TEXT REFERENCES "faculty"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "name" TEXT NOT NULL,
  "semester" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "start" TEXT NOT NULL,
  "end" TEXT NOT NULL,
  "room" TEXT NOT NULL
);
CREATE TRIGGER "rev_sections_INSERT" AFTER INSERT ON "sections" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_sections_UPDATE" AFTER UPDATE ON "sections" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_sections_DELETE" AFTER DELETE ON "sections" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "enrollments" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "studentId" TEXT REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "sectionId" TEXT REFERENCES "sections"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "recordedInstructor" TEXT,
  UNIQUE(studentId,sectionId)
);
CREATE TRIGGER "rev_enrollments_INSERT" AFTER INSERT ON "enrollments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_enrollments_UPDATE" AFTER UPDATE ON "enrollments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_enrollments_DELETE" AFTER DELETE ON "enrollments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "assignments" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "sectionId" TEXT REFERENCES "sections"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "title" TEXT NOT NULL,
  "dueDate" TEXT NOT NULL,
  "outOf" REAL NOT NULL,
  CHECK(outOf>0)
);
CREATE TRIGGER "rev_assignments_INSERT" AFTER INSERT ON "assignments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_assignments_UPDATE" AFTER UPDATE ON "assignments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_assignments_DELETE" AFTER DELETE ON "assignments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "submissions" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "assignmentId" TEXT REFERENCES "assignments"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "enrollmentId" TEXT REFERENCES "enrollments"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "submittedAt" TEXT,
  UNIQUE(enrollmentId,assignmentId)
);
CREATE TRIGGER "rev_submissions_INSERT" AFTER INSERT ON "submissions" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_submissions_UPDATE" AFTER UPDATE ON "submissions" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_submissions_DELETE" AFTER DELETE ON "submissions" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "grades" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "enrollmentId" TEXT REFERENCES "enrollments"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "kind" TEXT NOT NULL,
  "submissionId" TEXT REFERENCES "submissions"(id) DEFERRABLE INITIALLY DEFERRED,
  "score" REAL NOT NULL,
  "outOf" REAL NOT NULL,
  CHECK(kind IN ('midterm','assignment')),
  CHECK(outOf>0 AND score BETWEEN 0 AND outOf),
  CHECK((kind='midterm' AND submissionId IS NULL AND outOf=30) OR (kind='assignment' AND submissionId IS NOT NULL))
);
CREATE TRIGGER "rev_grades_INSERT" AFTER INSERT ON "grades" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_grades_UPDATE" AFTER UPDATE ON "grades" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_grades_DELETE" AFTER DELETE ON "grades" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "attendance" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "enrollmentId" TEXT REFERENCES "enrollments"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "attended" REAL NOT NULL,
  "total" REAL NOT NULL,
  UNIQUE(enrollmentId),
  CHECK(total>0 AND attended BETWEEN 0 AND total AND attended=CAST(attended AS INTEGER) AND total=CAST(total AS INTEGER))
);
CREATE TRIGGER "rev_attendance_INSERT" AFTER INSERT ON "attendance" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_attendance_UPDATE" AFTER UPDATE ON "attendance" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_attendance_DELETE" AFTER DELETE ON "attendance" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "requests" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "studentId" TEXT REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "sectionId" TEXT REFERENCES "sections"(id) DEFERRABLE INITIALLY DEFERRED,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "decidedBy" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED,
  "decidedAt" TEXT,
  "decisionNote" TEXT NOT NULL,
  "adminNote" TEXT NOT NULL,
  CHECK(kind IN ('excuse','gradeReview','enrollment')),
  CHECK(status IN ('pending','approved','rejected')),
  CHECK(kind='enrollment' OR sectionId IS NOT NULL),
  CHECK((status='pending' AND decidedBy IS NULL AND decidedAt IS NULL) OR (status<>'pending' AND decidedBy IS NOT NULL AND decidedAt IS NOT NULL))
);
CREATE TRIGGER "rev_requests_INSERT" AFTER INSERT ON "requests" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_requests_UPDATE" AFTER UPDATE ON "requests" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_requests_DELETE" AFTER DELETE ON "requests" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "appointments" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "studentId" TEXT REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "employeeId" TEXT REFERENCES "employees"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "date" TEXT NOT NULL,
  "time" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  CHECK(status IN ('scheduled','completed','cancelled'))
);
CREATE TRIGGER "rev_appointments_INSERT" AFTER INSERT ON "appointments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_appointments_UPDATE" AFTER UPDATE ON "appointments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_appointments_DELETE" AFTER DELETE ON "appointments" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "notifications" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "userId" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "text" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "read" INTEGER NOT NULL,
  CHECK(read IN (0,1))
);
CREATE TRIGGER "rev_notifications_INSERT" AFTER INSERT ON "notifications" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_notifications_UPDATE" AFTER UPDATE ON "notifications" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_notifications_DELETE" AFTER DELETE ON "notifications" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TABLE "audit" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "actorUserId" TEXT REFERENCES "users"(id) DEFERRABLE INITIALLY DEFERRED NOT NULL,
  "studentId" TEXT REFERENCES "students"(id) DEFERRABLE INITIALLY DEFERRED,
  "sectionId" TEXT REFERENCES "sections"(id) DEFERRABLE INITIALLY DEFERRED,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL
);
CREATE TRIGGER "rev_audit_INSERT" AFTER INSERT ON "audit" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_audit_UPDATE" AFTER UPDATE ON "audit" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE TRIGGER "rev_audit_DELETE" AFTER DELETE ON "audit" BEGIN UPDATE app_metadata SET value=CAST(value AS INTEGER)+1 WHERE key='revision'; END;
CREATE UNIQUE INDEX grade_assessment_unique ON grades(enrollmentId,kind,IFNULL(submissionId,''));
CREATE INDEX sections_faculty ON sections(facultyId);
CREATE INDEX enrollments_section ON enrollments(sectionId);
CREATE INDEX profiles_center ON student_profiles(learningCenter);
CREATE INDEX requests_student ON requests(studentId);
CREATE INDEX appointments_employee ON appointments(employeeId);

-- Cross-table academic invariants not expressible as simple foreign keys.
CREATE TRIGGER check_submissions_INSERT BEFORE INSERT ON submissions WHEN NOT EXISTS (SELECT 1 FROM assignments a JOIN enrollments e ON e.sectionId=a.sectionId WHERE a.id=NEW.assignmentId AND e.id=NEW.enrollmentId) BEGIN SELECT RAISE(ABORT, 'Submission must belong to the enrollment section'); END;
CREATE TRIGGER check_submissions_UPDATE BEFORE UPDATE ON submissions WHEN NOT EXISTS (SELECT 1 FROM assignments a JOIN enrollments e ON e.sectionId=a.sectionId WHERE a.id=NEW.assignmentId AND e.id=NEW.enrollmentId) BEGIN SELECT RAISE(ABORT, 'Submission must belong to the enrollment section'); END;
CREATE TRIGGER check_grades_INSERT BEFORE INSERT ON grades WHEN NEW.kind='assignment' AND NOT EXISTS (SELECT 1 FROM submissions s JOIN assignments a ON a.id=s.assignmentId WHERE s.id=NEW.submissionId AND s.enrollmentId=NEW.enrollmentId AND s.submittedAt IS NOT NULL AND a.outOf=NEW.outOf) BEGIN SELECT RAISE(ABORT, 'Assignment grade does not match a submitted assignment'); END;
CREATE TRIGGER check_grades_UPDATE BEFORE UPDATE ON grades WHEN NEW.kind='assignment' AND NOT EXISTS (SELECT 1 FROM submissions s JOIN assignments a ON a.id=s.assignmentId WHERE s.id=NEW.submissionId AND s.enrollmentId=NEW.enrollmentId AND s.submittedAt IS NOT NULL AND a.outOf=NEW.outOf) BEGIN SELECT RAISE(ABORT, 'Assignment grade does not match a submitted assignment'); END;
CREATE TRIGGER check_enrollments_INSERT BEFORE INSERT ON enrollments WHEN EXISTS (SELECT 1 FROM enrollments e JOIN sections old ON old.id=e.sectionId JOIN sections incoming ON incoming.id=NEW.sectionId WHERE e.studentId=NEW.studentId AND old.courseId=incoming.courseId AND e.id<>NEW.id) BEGIN SELECT RAISE(ABORT, 'Duplicate course enrollment'); END;
CREATE TRIGGER check_enrollments_UPDATE BEFORE UPDATE ON enrollments WHEN EXISTS (SELECT 1 FROM enrollments e JOIN sections old ON old.id=e.sectionId JOIN sections incoming ON incoming.id=NEW.sectionId WHERE e.studentId=NEW.studentId AND old.courseId=incoming.courseId AND e.id<>NEW.id) BEGIN SELECT RAISE(ABORT, 'Duplicate course enrollment'); END;
CREATE TRIGGER check_requests_INSERT BEFORE INSERT ON requests WHEN NEW.sectionId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.studentId=NEW.studentId AND e.sectionId=NEW.sectionId) BEGIN SELECT RAISE(ABORT, 'Request requires matching enrollment'); END;
CREATE TRIGGER check_requests_UPDATE BEFORE UPDATE ON requests WHEN NEW.sectionId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.studentId=NEW.studentId AND e.sectionId=NEW.sectionId) BEGIN SELECT RAISE(ABORT, 'Request requires matching enrollment'); END;
CREATE TRIGGER check_appointments_INSERT BEFORE INSERT ON appointments WHEN NOT EXISTS (SELECT 1 FROM employees e JOIN student_profiles s ON s.learningCenter=e.center WHERE e.id=NEW.employeeId AND s.id=NEW.studentId) BEGIN SELECT RAISE(ABORT, 'Appointment must match assigned campus'); END;
CREATE TRIGGER check_appointments_UPDATE BEFORE UPDATE ON appointments WHEN NOT EXISTS (SELECT 1 FROM employees e JOIN student_profiles s ON s.learningCenter=e.center WHERE e.id=NEW.employeeId AND s.id=NEW.studentId) BEGIN SELECT RAISE(ABORT, 'Appointment must match assigned campus'); END;
CREATE TRIGGER check_audit_INSERT BEFORE INSERT ON audit WHEN NOT ((NEW.targetType='request' AND EXISTS(SELECT 1 FROM requests WHERE id=NEW.targetId)) OR (NEW.targetType='grade' AND EXISTS(SELECT 1 FROM grades WHERE id=NEW.targetId)) OR (NEW.targetType='attendance' AND EXISTS(SELECT 1 FROM attendance WHERE id=NEW.targetId)) OR (NEW.targetType='student' AND EXISTS(SELECT 1 FROM students WHERE id=NEW.targetId)) OR (NEW.targetType='appointment' AND EXISTS(SELECT 1 FROM appointments WHERE id=NEW.targetId)) OR (NEW.targetType='notification' AND EXISTS(SELECT 1 FROM notifications WHERE id=NEW.targetId))) BEGIN SELECT RAISE(ABORT,'Invalid audit target'); END;
CREATE TRIGGER check_audit_UPDATE BEFORE UPDATE ON audit WHEN NOT ((NEW.targetType='request' AND EXISTS(SELECT 1 FROM requests WHERE id=NEW.targetId)) OR (NEW.targetType='grade' AND EXISTS(SELECT 1 FROM grades WHERE id=NEW.targetId)) OR (NEW.targetType='attendance' AND EXISTS(SELECT 1 FROM attendance WHERE id=NEW.targetId)) OR (NEW.targetType='student' AND EXISTS(SELECT 1 FROM students WHERE id=NEW.targetId)) OR (NEW.targetType='appointment' AND EXISTS(SELECT 1 FROM appointments WHERE id=NEW.targetId)) OR (NEW.targetType='notification' AND EXISTS(SELECT 1 FROM notifications WHERE id=NEW.targetId))) BEGIN SELECT RAISE(ABORT,'Invalid audit target'); END;
CREATE TRIGGER protect_audit_requests BEFORE DELETE ON requests WHEN EXISTS(SELECT 1 FROM audit WHERE targetType='request' AND targetId=OLD.id) BEGIN SELECT RAISE(ABORT,'Referenced audit target'); END;
CREATE TRIGGER protect_audit_grades BEFORE DELETE ON grades WHEN EXISTS(SELECT 1 FROM audit WHERE targetType='grade' AND targetId=OLD.id) BEGIN SELECT RAISE(ABORT,'Referenced audit target'); END;
CREATE TRIGGER protect_audit_attendance BEFORE DELETE ON attendance WHEN EXISTS(SELECT 1 FROM audit WHERE targetType='attendance' AND targetId=OLD.id) BEGIN SELECT RAISE(ABORT,'Referenced audit target'); END;
CREATE TRIGGER protect_audit_students BEFORE DELETE ON students WHEN EXISTS(SELECT 1 FROM audit WHERE targetType='student' AND targetId=OLD.id) BEGIN SELECT RAISE(ABORT,'Referenced audit target'); END;
CREATE TRIGGER protect_audit_appointments BEFORE DELETE ON appointments WHEN EXISTS(SELECT 1 FROM audit WHERE targetType='appointment' AND targetId=OLD.id) BEGIN SELECT RAISE(ABORT,'Referenced audit target'); END;
CREATE TRIGGER protect_audit_notifications BEFORE DELETE ON notifications WHEN EXISTS(SELECT 1 FROM audit WHERE targetType='notification' AND targetId=OLD.id) BEGIN SELECT RAISE(ABORT,'Referenced audit target'); END;

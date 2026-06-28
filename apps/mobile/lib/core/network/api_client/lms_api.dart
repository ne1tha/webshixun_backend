// ignore_for_file: use_null_aware_elements
import 'package:dio/dio.dart';
import '../../constants/api_constants.dart';
import '../dio_client.dart';

class LmsApi {
  final Dio _dio = DioClient.create(baseUrl: ApiConstants.lmsBaseUrl);

  Future<Map<String, dynamic>> batchImportStudents({
    required String courseId,
    required List<int> fileBytes,
    required String fileName,
  }) async {
    final formData = FormData.fromMap({
      'course_id': courseId,
      'file': MultipartFile.fromBytes(fileBytes, filename: fileName),
    });
    final r = await _dio.post('/students/batch-import', data: formData);
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getCourseStudents({required String courseId}) async {
    final r = await _dio.get('/courses/$courseId/students');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getStudent({required String studentId}) async {
    final r = await _dio.get('/students/$studentId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateStudent({
    required String studentId,
    String? name,
    String? email,
    int? trustLevel,
  }) async {
    final r = await _dio.put('/students/$studentId', data: {
      if (name != null) 'name': name,
      if (email != null) 'email': email,
      if (trustLevel != null) 'trust_level': trustLevel,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createFeedbackEvent({
    required String submissionId,
    required String eventType,
    required String timestamp,
  }) async {
    final r = await _dio.post('/feedback-events', data: {
      'submission_id': submissionId,
      'event_type': eventType,
      'timestamp': timestamp,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getSpacedRepetitionDue({
    required String studentId,
    required String courseId,
    int? limit,
  }) async {
    final r = await _dio.get('/spaced-repetition/$studentId/due', queryParameters: {
      'course_id': courseId,
      if (limit != null) 'limit': limit,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> submitSpacedRepetitionResult({
    required String studentId,
    required String kcId,
    required int rating,
  }) async {
    final r = await _dio.post('/spaced-repetition/$studentId/review-result', data: {
      'kc_id': kcId,
      'rating': rating,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getAtRiskStudents({required String courseId}) async {
    final r = await _dio.get('/early-warning/at-risk/$courseId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getStudentAchievements({required String studentId}) async {
    final r = await _dio.get('/gamification/$studentId/achievements');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> triggerGamification({
    required String studentId,
    required String eventType,
    Map<String, dynamic>? eventData,
  }) async {
    final r = await _dio.post('/gamification/trigger', data: {
      'student_id': studentId,
      'event_type': eventType,
      if (eventData != null) 'event_data': eventData,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getAdaptiveNextDifficulty({
    required String studentId,
    required String kcId,
    int? recentWindow,
  }) async {
    final r = await _dio.get('/adaptive/next-difficulty/$studentId', queryParameters: {
      'kc_id': kcId,
      if (recentWindow != null) 'recent_window': recentWindow,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> startAntiCopilotTask({
    required String studentId,
    required String taskId,
  }) async {
    final r = await _dio.post('/anti-copilot/start-task', data: {
      'student_id': studentId,
      'task_id': taskId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> requestAntiCopilotHint({
    required String sessionId,
    required String studentId,
    required String currentCode,
    required String question,
  }) async {
    final r = await _dio.post('/anti-copilot/$sessionId/request-hint', data: {
      'student_id': studentId,
      'current_code': currentCode,
      'question': question,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getAntiCopilotDependencyReport({
    required String studentId,
    required String courseId,
  }) async {
    final r = await _dio.get('/anti-copilot/dependency-report/$studentId',
        queryParameters: {'course_id': courseId});
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> generateExam({
    required String courseId,
    required String mode,
    required int totalQuestions,
    List<String>? kcIds,
    Map<String, dynamic>? difficultyRange,
    List<String>? questionTypes,
    String? targetStudentId,
  }) async {
    final r = await _dio.post('/exam/generate', data: {
      'course_id': courseId,
      'mode': mode,
      'total_questions': totalQuestions,
      if (kcIds != null) 'kc_ids': kcIds,
      if (difficultyRange != null) 'difficulty_range': difficultyRange,
      if (questionTypes != null) 'question_types': questionTypes,
      if (targetStudentId != null) 'target_student_id': targetStudentId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> submitTask({
    required String taskId,
    required String studentId,
    required String taskType,
    required String contentUrl,
  }) async {
    final r = await _dio.post('/tasks/$taskId/submit', data: {
      'student_id': studentId,
      'task_type': taskType,
      'content_url': contentUrl,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getTaskSubmissions({
    required String taskId,
    String? studentId,
  }) async {
    final r = await _dio.get('/tasks/$taskId/submissions', queryParameters: {
      if (studentId != null) 'student_id': studentId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> gradeCode({
    required String submissionId,
    required String notebookPath,
    required String agZipPath,
    int? timeout,
  }) async {
    final r = await _dio.post('/grade/code', data: {
      'submission_id': submissionId,
      'notebook_path': notebookPath,
      'ag_zip_path': agZipPath,
      if (timeout != null) 'timeout': timeout,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> gradeReport({
    required String submissionId,
    required String contentPath,
    required String rubricMd,
    String? model,
  }) async {
    final r = await _dio.post('/grade/report', data: {
      'submission_id': submissionId,
      'content_path': contentPath,
      'rubric_md': rubricMd,
      if (model != null) 'model': model,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> trackVideoEvent({
    required String studentId,
    required String videoId,
    required String verb,
    required double timeFrom,
    required double timeTo,
    required String timestamp,
  }) async {
    final r = await _dio.post('/video/event', data: {
      'student_id': studentId,
      'video_id': videoId,
      'verb': verb,
      'time_from': timeFrom,
      'time_to': timeTo,
      'timestamp': timestamp,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getVideoHeatmap({
    required String videoId,
    String? studentId,
    int? bucketSeconds,
  }) async {
    final r = await _dio.get('/video/$videoId/heatmap', queryParameters: {
      if (studentId != null) 'student_id': studentId,
      if (bucketSeconds != null) 'bucket_seconds': bucketSeconds,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getStudentAnalytics({
    required String studentId,
    required String courseId,
  }) async {
    final r = await _dio.get('/analytics/student/$studentId',
        queryParameters: {'course_id': courseId});
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getClassAnalytics({required String courseId}) async {
    final r = await _dio.get('/analytics/class/$courseId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> trackEvent({
    required String studentId,
    required String verb,
    required String objectType,
    required String objectId,
    required String timestamp,
    Map<String, dynamic>? result,
    Map<String, dynamic>? context,
  }) async {
    final r = await _dio.post('/events/track', data: {
      'student_id': studentId,
      'verb': verb,
      'object_type': objectType,
      'object_id': objectId,
      'timestamp': timestamp,
      if (result != null) 'result': result,
      if (context != null) 'context': context,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getStudentEvents({
    required String studentId,
    required String courseId,
    int? limit,
  }) async {
    final r = await _dio.get('/events/student/$studentId', queryParameters: {
      'course_id': courseId,
      if (limit != null) 'limit': limit,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getFeedbackLoop({
    required String studentId,
    required String taskId,
  }) async {
    final r = await _dio.get('/feedback-loop/student/$studentId/task/$taskId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> triggerEarlyWarningIntervention({
    required String studentId,
    required String interventionType,
  }) async {
    final r = await _dio.post('/early-warning/trigger-intervention', data: {
      'student_id': studentId,
      'intervention_type': interventionType,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getNarrativeChapter({
    required String kcId,
    required String studentId,
  }) async {
    final r = await _dio.get('/narrative/chapter/$kcId',
        queryParameters: {'student_id': studentId});
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getFoggTrigger({
    required String studentId,
    required String courseId,
    required String currentTaskId,
  }) async {
    final r = await _dio.post('/motivation/fogg-trigger/$studentId', data: {
      'course_id': courseId,
      'current_task_id': currentTaskId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> generateCodeQuestion({
    required String kcId,
    required double difficultyB,
    required String bloomLevel,
    String? contextText,
  }) async {
    final r = await _dio.post('/question/generate-code', data: {
      'kc_id': kcId,
      'difficulty_b': difficultyB,
      'bloom_level': bloomLevel,
      if (contextText != null) 'context_text': contextText,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> listDiscussionQuestions({
    required String courseId,
    String? order,
    String? kcId,
    int? page,
    int? pageSize,
  }) async {
    final r = await _dio.get('/discussion/questions', queryParameters: {
      'course_id': courseId,
      if (order != null) 'order': order,
      if (kcId != null) 'kc_id': kcId,
      if (page != null) 'page': page,
      if (pageSize != null) 'page_size': pageSize,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createDiscussionQuestion({
    required String courseId,
    required String title,
    required String bodyMd,
    List<String>? kcIds,
    String? anchorType,
    String? anchorId,
  }) async {
    final r = await _dio.post('/discussion/questions', data: {
      'course_id': courseId,
      'title': title,
      'body_md': bodyMd,
      if (kcIds != null) 'kc_ids': kcIds,
      if (anchorType != null) 'anchor_type': anchorType,
      if (anchorId != null) 'anchor_id': anchorId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> answerDiscussionQuestion({
    required String questionId,
    required String bodyMd,
  }) async {
    final r = await _dio.post('/discussion/questions/$questionId/answers', data: {
      'body_md': bodyMd,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> listForumThreads({
    required String courseId,
    String? status,
    String? order,
    int? page,
  }) async {
    final r = await _dio.get('/forums/threads', queryParameters: {
      'course_id': courseId,
      if (status != null) 'status': status,
      if (order != null) 'order': order,
      if (page != null) 'page': page,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createForumThread({
    required String courseId,
    required String title,
    required String bodyMd,
    List<String>? categoryIds,
    String? anchorType,
    String? anchorId,
    bool? isAnonymous,
  }) async {
    final r = await _dio.post('/forums/threads', data: {
      'course_id': courseId,
      'title': title,
      'body_md': bodyMd,
      if (categoryIds != null) 'category_ids': categoryIds,
      if (anchorType != null) 'anchor_type': anchorType,
      if (anchorId != null) 'anchor_id': anchorId,
      if (isAnonymous != null) 'is_anonymous': isAnonymous,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> listAnnotations({
    required String anchorType,
    required String anchorId,
    bool? includePrivate,
  }) async {
    final r = await _dio.get('/annotations', queryParameters: {
      'anchor_type': anchorType,
      'anchor_id': anchorId,
      if (includePrivate != null) 'include_private': includePrivate,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createAnnotation({
    required String anchorType,
    required String anchorId,
    required Map<String, dynamic> positionJson,
    required String bodyMd,
    bool? isPrivate,
  }) async {
    final r = await _dio.post('/annotations', data: {
      'anchor_type': anchorType,
      'anchor_id': anchorId,
      'position_json': positionJson,
      'body_md': bodyMd,
      if (isPrivate != null) 'is_private': isPrivate,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> listPeerReviewAssignments({String? taskId}) async {
    final r = await _dio.get('/peer-reviews/assignments', queryParameters: {
      if (taskId != null) 'task_id': taskId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createPeerReviewAssignment({
    required String taskId,
    required String assignmentStrategy,
    int? reviewsPerSubmission,
  }) async {
    final r = await _dio.post('/peer-reviews/assignments', data: {
      'task_id': taskId,
      'assignment_strategy': assignmentStrategy,
      if (reviewsPerSubmission != null) 'reviews_per_submission': reviewsPerSubmission,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> submitRubricReview({
    required String assignmentId,
    required List<Map<String, dynamic>> rubricItems,
    String? overallCommentMd,
  }) async {
    final r = await _dio.post('/rubric-reviews/$assignmentId/submit', data: {
      'rubric_items': rubricItems,
      if (overallCommentMd != null) 'overall_comment_md': overallCommentMd,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> reportContent({
    required String objectId,
    required String objectType,
    required String reason,
    String? description,
  }) async {
    final r = await _dio.post('/moderation/reports', data: {
      'object_id': objectId,
      'object_type': objectType,
      'reason': reason,
      if (description != null) 'description': description,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createGradeDraft({
    required String submissionId,
    required String graderId,
    double? score,
    double? aiConfidenceScore,
  }) async {
    final r = await _dio.post('/submissions/$submissionId/grade', data: {
      'grader_id': graderId,
      if (score != null) 'score': score,
      if (aiConfidenceScore != null) 'ai_confidence_score': aiConfidenceScore,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getGrade({required String submissionId}) async {
    final r = await _dio.get('/submissions/$submissionId/grade');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getGradeById({
    required String submissionId,
    required String gradeId,
  }) async {
    final r = await _dio.get('/submissions/$submissionId/grade/$gradeId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateGradeDraft({
    required String submissionId,
    required String gradeId,
    double? score,
    List<Map<String, dynamic>>? rubricItems,
    String? feedbackMd,
    bool? integrityFlag,
    String? versionToken,
  }) async {
    final r = await _dio.put('/submissions/$submissionId/grade/$gradeId', data: {
      if (score != null) 'score': score,
      if (rubricItems != null) 'rubric_items': rubricItems,
      if (feedbackMd != null) 'feedback_md': feedbackMd,
      if (integrityFlag != null) 'integrity_flag': integrityFlag,
      if (versionToken != null) 'version_token': versionToken,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> publishGrade({
    required String submissionId,
    required String gradeId,
    required bool notifyStudent,
  }) async {
    final r = await _dio.post('/submissions/$submissionId/grade/$gradeId/publish', data: {
      'notify_student': notifyStudent,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> undoPublishGrade({
    required String submissionId,
    required String gradeId,
  }) async {
    final r = await _dio.post('/submissions/$submissionId/grade/$gradeId/undo-publish');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getClassFeedbackAdoptionByKc({
    required String courseId,
    List<String>? taskIds,
  }) async {
    final r = await _dio.get('/analytics/class/$courseId/feedback-adoption-by-kc',
        queryParameters: {
          if (taskIds != null) 'task_ids': taskIds,
        });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> examJudgeRun({
    required String examSessionId,
    required String questionId,
    required String sourceCode,
    required String language,
    String? stdin,
  }) async {
    final r = await _dio.post('/exam/judge-run', data: {
      'exam_session_id': examSessionId,
      'question_id': questionId,
      'source_code': sourceCode,
      'language': language,
      if (stdin != null) 'stdin': stdin,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> examJudgeSubmit({
    required String examSessionId,
    required String questionId,
    required String sourceCode,
    required String language,
  }) async {
    final r = await _dio.post('/exam/judge-submit', data: {
      'exam_session_id': examSessionId,
      'question_id': questionId,
      'source_code': sourceCode,
      'language': language,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> executionCallback({
    required String token,
    required Map<String, dynamic> status,
    String? stdout,
    String? stderr,
    String? compileOutput,
    required String time,
    required int memory,
  }) async {
    final r = await _dio.post('/internal/execution-callback', data: {
      'token': token,
      'status': status,
      'stdout': stdout,
      'stderr': stderr,
      'compile_output': compileOutput,
      'time': time,
      'memory': memory,
    });
    return r.data as Map<String, dynamic>;
  }
}

// ignore_for_file: use_null_aware_elements
import 'package:dio/dio.dart';
import '../../constants/api_constants.dart';
import '../dio_client.dart';

class AiTutorApi {
  final Dio _dio = DioClient.create(baseUrl: ApiConstants.aiTutorBaseUrl);

  Future<Map<String, dynamic>> tutorTurn({
    required String studentId,
    required String capability,
    required String query,
    String? sessionId,
    List<String>? tools,
    Map<String, dynamic>? context,
  }) async {
    final r = await _dio.post('/tutor/turn', data: {
      'student_id': studentId,
      'capability': capability,
      'query': query,
      if (sessionId != null) 'session_id': sessionId,
      if (tools != null) 'tools': tools,
      if (context != null) 'context': context,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> startSocratic({
    required String studentId,
    required String submissionId,
    required String code,
    required String errorType,
    required String errorMessage,
    List<String>? misconceptionLabels,
  }) async {
    final r = await _dio.post('/socratic/start', data: {
      'student_id': studentId,
      'submission_id': submissionId,
      'code': code,
      'error_type': errorType,
      'error_message': errorMessage,
      if (misconceptionLabels != null) 'misconception_labels': misconceptionLabels,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> respondSocratic({
    required String dialogSessionId,
    required String studentResponse,
  }) async {
    final r = await _dio.post('/socratic/$dialogSessionId/respond', data: {
      'student_response': studentResponse,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> diagnoseMisconception({
    required String studentId,
    required String code,
    required String errorOutput,
    required String questionId,
    List<String>? priorMisconceptions,
  }) async {
    final r = await _dio.post('/misconception/diagnose', data: {
      'student_id': studentId,
      'code': code,
      'error_output': errorOutput,
      'question_id': questionId,
      if (priorMisconceptions != null) 'prior_misconceptions': priorMisconceptions,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateLearnerStateMisconception({
    required String studentId,
    List<String>? misconceptionLabels,
    List<String>? resolvedLabels,
  }) async {
    final r = await _dio.post('/misconception/update-learner-state', data: {
      'student_id': studentId,
      if (misconceptionLabels != null) 'misconception_labels': misconceptionLabels,
      if (resolvedLabels != null) 'resolved_labels': resolvedLabels,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> explainRecommendation({
    required String studentId,
    required String recommendationType,
    required String recommendationId,
    Map<String, double>? contextKcMastery,
  }) async {
    final r = await _dio.get('/xai/explain-recommendation', queryParameters: {
      'student_id': studentId,
      'recommendation_type': recommendationType,
      'recommendation_id': recommendationId,
      if (contextKcMastery != null) 'context_kcMastery': contextKcMastery,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> scaffoldMetacognition({
    required String studentId,
    required String trigger,
    required String taskId,
  }) async {
    final r = await _dio.post('/metacognition/scaffold', data: {
      'student_id': studentId,
      'trigger': trigger,
      'task_id': taskId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> startPeerAiSession({
    required String studentId,
    required String mode,
    required String kcId,
    String? difficulty,
  }) async {
    final r = await _dio.post('/peer-ai/start-session', data: {
      'student_id': studentId,
      'mode': mode,
      'kc_id': kcId,
      if (difficulty != null) 'difficulty': difficulty,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> interactPeerAi({
    required String sessionId,
    required String studentMessage,
  }) async {
    final r = await _dio.post('/peer-ai/$sessionId/interact', data: {
      'student_message': studentMessage,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> pauseSocratic({
    required String dialogSessionId,
    String? clientDraft,
    String? pauseReason,
  }) async {
    final r = await _dio.post('/socratic/$dialogSessionId/pause', data: {
      if (clientDraft != null) 'client_draft': clientDraft,
      if (pauseReason != null) 'pause_reason': pauseReason,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> resumeSocratic({
    required String dialogSessionId,
    required String studentId,
  }) async {
    final r = await _dio.post('/socratic/$dialogSessionId/resume', data: {
      'student_id': studentId,
    });
    return r.data as Map<String, dynamic>;
  }
}

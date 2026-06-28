// ignore_for_file: use_null_aware_elements
import 'package:dio/dio.dart';
import '../../constants/api_constants.dart';
import '../dio_client.dart';

class LightragKgApi {
  final Dio _dio = DioClient.create(baseUrl: ApiConstants.lightragBaseUrl);

  Future<Map<String, dynamic>> uploadMaterial({
    required List<int> fileBytes,
    required String fileName,
    required String courseId,
    required int trustLevel,
    String? sourceType,
    String? chunkingStrategy,
  }) async {
    final formData = FormData.fromMap({
      'file': MultipartFile.fromBytes(fileBytes, filename: fileName),
      'course_id': courseId,
      'trust_level': trustLevel,
      if (sourceType != null) 'source_type': sourceType,
      if (chunkingStrategy != null) 'chunking_strategy': chunkingStrategy,
    });
    final r = await _dio.post('/kg/upload-material', data: formData);
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getKgStatus({required String trackId}) async {
    final r = await _dio.get('/kg/status/$trackId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getGraph({
    required String courseId,
    String? label,
    int? maxDepth,
    int? maxNodes,
    String? studentId,
  }) async {
    final r = await _dio.get('/kg/graph', queryParameters: {
      'course_id': courseId,
      if (label != null) 'label': label,
      if (maxDepth != null) 'max_depth': maxDepth,
      if (maxNodes != null) 'max_nodes': maxNodes,
      if (studentId != null) 'student_id': studentId,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getLearnerMap({
    required String studentId,
    required String courseId,
    String? kcFilter,
  }) async {
    final r = await _dio.get('/kg/learner-map/$studentId', queryParameters: {
      'course_id': courseId,
      if (kcFilter != null) 'kc_filter': kcFilter,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> contributeNode({
    required String studentId,
    required String conceptName,
    required String entityType,
    required String description,
    List<String>? relatedKcIds,
    String? sourceReference,
  }) async {
    final r = await _dio.post('/kg/contribute-node', data: {
      'student_id': studentId,
      'concept_name': conceptName,
      'entity_type': entityType,
      'description': description,
      if (relatedKcIds != null) 'related_kc_ids': relatedKcIds,
      if (sourceReference != null) 'source_reference': sourceReference,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> qaQuery({
    required String studentId,
    required String query,
    required String courseId,
    String? sessionId,
    bool? stream,
    List<String>? weakKcs,
    int? trustLevelMin,
  }) async {
    final r = await _dio.post('/qa/query', data: {
      'student_id': studentId,
      'query': query,
      'course_id': courseId,
      if (sessionId != null) 'session_id': sessionId,
      if (stream != null) 'stream': stream,
      if (weakKcs != null) 'weak_kcs': weakKcs,
      if (trustLevelMin != null) 'trust_level_min': trustLevelMin,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> ktInfer({
    required String studentId,
    required List<Map<String, dynamic>> interactions,
  }) async {
    final r = await _dio.post('/kt/infer', data: {
      'student_id': studentId,
      'interactions': interactions,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getLearningPath({
    required String studentId,
    required String courseId,
  }) async {
    final r = await _dio.get('/learning-path/$studentId',
        queryParameters: {'course_id': courseId});
    return r.data as Map<String, dynamic>;
  }
}

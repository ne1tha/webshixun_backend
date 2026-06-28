// ignore_for_file: use_null_aware_elements
import 'package:dio/dio.dart';
import '../../constants/api_constants.dart';
import '../dio_client.dart';

class CommunityApi {
  final Dio _dio = DioClient.create(baseUrl: ApiConstants.communityBaseUrl);

  Future<Map<String, dynamic>> getResources() async {
    final r = await _dio.get('/resources');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createResource({
    required String studentId,
    required String title,
    required String type,
    required String contentUrl,
    List<String>? relatedKcs,
    String? description,
  }) async {
    final r = await _dio.post('/resources', data: {
      'student_id': studentId,
      'title': title,
      'type': type,
      'content_url': contentUrl,
      if (relatedKcs != null) 'related_kcs': relatedKcs,
      if (description != null) 'description': description,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getResource({required String resourceId}) async {
    final r = await _dio.get('/resources/$resourceId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateResource({
    required String resourceId,
    required String ifMatch,
    String? title,
    String? contentUrl,
    List<String>? relatedKcs,
    String? description,
  }) async {
    final r = await _dio.put(
      '/resources/$resourceId',
      data: {
        if (title != null) 'title': title,
        if (contentUrl != null) 'content_url': contentUrl,
        if (relatedKcs != null) 'related_kcs': relatedKcs,
        if (description != null) 'description': description,
      },
      options: Options(headers: {'If-Match': ifMatch}),
    );
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> deleteResource({
    required String resourceId,
    bool? force,
  }) async {
    final r = await _dio.delete(
      '/resources/$resourceId',
      queryParameters: {if (force != null) 'force': force},
    );
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> reviewResource({
    required String resourceId,
    required String reviewerId,
    required String action,
    String? feedback,
    int? trustLevelOverride,
  }) async {
    final r = await _dio.post('/resources/$resourceId/review', data: {
      'reviewer_id': reviewerId,
      'action': action,
      if (feedback != null) 'feedback': feedback,
      if (trustLevelOverride != null) 'trust_level_override': trustLevelOverride,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getReviewQueue({
    required String courseId,
    String? status,
  }) async {
    final r = await _dio.get('/resources/review-queue', queryParameters: {
      'course_id': courseId,
      if (status != null) 'status': status,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> autoAssessContentQuality({
    required String resourceId,
    required String contentText,
    required String resourceType,
    List<String>? relatedKcs,
  }) async {
    final r = await _dio.post('/content-quality/auto-assess', data: {
      'resource_id': resourceId,
      'content_text': contentText,
      'resource_type': resourceType,
      if (relatedKcs != null) 'related_kcs': relatedKcs,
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

  Future<Map<String, dynamic>> vote({
    required String objectId,
    required String objectType,
    required String direction,
  }) async {
    final r = await _dio.post('/discussion/vote', data: {
      'object_id': objectId,
      'object_type': objectType,
      'direction': direction,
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

  Future<Map<String, dynamic>> listPeerReviewAssignments() async {
    final r = await _dio.get('/peer-reviews/assignments');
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

  Future<Map<String, dynamic>> submitPeerReview({
    required String assignmentId,
    required List<Map<String, dynamic>> rubricAnswers,
    required String overallCommentMd,
    List<Map<String, dynamic>>? codeAnnotations,
  }) async {
    final r = await _dio.post('/peer-reviews/$assignmentId/submit', data: {
      'rubric_answers': rubricAnswers,
      'overall_comment_md': overallCommentMd,
      if (codeAnnotations != null) 'code_annotations': codeAnnotations,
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

  Future<Map<String, dynamic>> actionModerationReport({
    required String reportId,
    required String action,
    String? note,
  }) async {
    final r = await _dio.post('/moderation/reports/$reportId/action', data: {
      'action': action,
      if (note != null) 'note': note,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> markAnnotationStale({
    required String annotationId,
    required bool isStale,
  }) async {
    final r = await _dio.post('/annotations/$annotationId/stale', data: {
      'is_stale': isStale,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> crowdAggregateContentQuality({
    required String resourceId,
    required List<Map<String, dynamic>> ratings,
  }) async {
    final r = await _dio.post('/content-quality/crowd-aggregate', data: {
      'resource_id': resourceId,
      'ratings': ratings,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> acceptAnswer({required String answerId}) async {
    final r = await _dio.post('/discussion/answers/$answerId/accept');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateForumThreadStatus({
    required String threadId,
    required String status,
  }) async {
    final r = await _dio.patch('/forums/threads/$threadId/status', data: {
      'status': status,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> endorseForumPost({required String postId}) async {
    final r = await _dio.post('/forums/posts/$postId/endorse');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getRubricReviewCalibration({required String taskId}) async {
    final r = await _dio.post('/rubric-reviews/task/$taskId/calibration');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> listNodeProposals({
    required String courseId,
    String? status,
    String? sortBy,
    int? page,
    int? pageSize,
  }) async {
    final r = await _dio.get('/node-proposals', queryParameters: {
      'course_id': courseId,
      if (status != null) 'status': status,
      if (sortBy != null) 'sort_by': sortBy,
      if (page != null) 'page': page,
      if (pageSize != null) 'page_size': pageSize,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> createNodeProposal({
    required String courseId,
    required String proposedName,
    required String proposedDescription,
    required String rationale,
    String? proposedParentKcId,
    String? proposedBloomLevel,
    String? proposedDifficulty,
  }) async {
    final r = await _dio.post('/node-proposals', data: {
      'course_id': courseId,
      'proposed_name': proposedName,
      'proposed_description': proposedDescription,
      'rationale': rationale,
      if (proposedParentKcId != null) 'proposed_parent_kc_id': proposedParentKcId,
      if (proposedBloomLevel != null) 'proposed_bloom_level': proposedBloomLevel,
      if (proposedDifficulty != null) 'proposed_difficulty': proposedDifficulty,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getNodeProposal({required String proposalId}) async {
    final r = await _dio.get('/node-proposals/$proposalId');
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> voteNodeProposal({
    required String proposalId,
    required String voteType,
  }) async {
    final r = await _dio.post('/node-proposals/$proposalId/vote', data: {
      'vote_type': voteType,
    });
    return r.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> reviewNodeProposal({
    required String proposalId,
    required String decision,
    required String reviewNote,
    String? mergeTargetKcId,
    Map<String, dynamic>? kcOverride,
  }) async {
    final r = await _dio.post('/node-proposals/$proposalId/review', data: {
      'decision': decision,
      'review_note': reviewNote,
      if (mergeTargetKcId != null) 'merge_target_kc_id': mergeTargetKcId,
      if (kcOverride != null) 'kc_override': kcOverride,
    });
    return r.data as Map<String, dynamic>;
  }
}

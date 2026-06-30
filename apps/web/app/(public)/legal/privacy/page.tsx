export const metadata = {
  title: "隐私政策 | Python 数据学习平台",
  description: "python-data-nexus 平台隐私政策，说明我们如何收集、使用和保护您的个人信息。",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 text-gray-800">
      <h1 className="mb-2 text-3xl font-bold tracking-tight text-gray-900">隐私政策</h1>
      <p className="mb-8 text-sm text-gray-500">
        生效日期：2026-01-01 &nbsp;|&nbsp; 版本：1.0
      </p>

      <p className="mb-6 text-sm leading-relaxed">
        本隐私政策适用于 python-data-nexus 智慧教育平台（以下简称"本平台"或"我们"）。
        我们高度重视您的个人信息安全，并严格遵守《中华人民共和国个人信息保护法》（PIPL）
        及相关法律法规。请在使用本平台前仔细阅读本政策。
      </p>

      {/* Section 1 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">一、数据收集范围</h2>
        <p className="mb-2 text-sm leading-relaxed">我们在以下场景中收集您的信息：</p>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            <strong>注册信息</strong>：姓名、电子邮箱、角色（学生 / 教师）、
            编程基础水平（可选）、学习目标（可选）。
          </li>
          <li>
            <strong>学习行为数据</strong>：课程浏览记录、任务完成情况、答题时长、
            知识点掌握状态、视频观看热力图（播放时长、跳过位置、重复片段）。
          </li>
          <li>
            <strong>代码提交记录</strong>：您在平台编辑器中提交的代码内容、运行结果、
            修改历史，用于自动批改和学情分析。
          </li>
          <li>
            <strong>社区贡献内容</strong>：您上传的学习资源、在讨论区发布的内容、
            对他人回答的评价。
          </li>
          <li>
            <strong>设备与访问信息</strong>：IP 地址、浏览器类型、操作系统、
            访问时间戳（仅用于安全审计，不作行为画像）。
          </li>
        </ul>
      </section>

      {/* Section 2 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">二、数据使用目的</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            <strong>个性化推荐</strong>：基于您的历史学习行为和知识掌握状态，
            推荐下一步学习任务和复习内容。
          </li>
          <li>
            <strong>AI 辅助批改</strong>：将您的代码提交发送至 AI 服务进行语义分析，
            生成批改反馈。发送前经过脱敏处理，去除可识别个人身份的标识。
          </li>
          <li>
            <strong>成绩统计与分析</strong>：生成您的学习进度报告，供您本人查阅；
            教师可查阅班级聚合统计，不涉及其他学生个人明细。
          </li>
          <li>
            <strong>安全与合规</strong>：防止账户滥用、内容违规和系统攻击。
          </li>
          <li>
            <strong>平台改进</strong>：以匿名、聚合的方式分析平台功能使用情况，
            改善产品体验。
          </li>
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          我们不会将您的个人信息用于上述目的以外的任何用途，
          也不会将您的信息用于与本平台无关的广告推送或商业分析。
        </p>
      </section>

      {/* Section 3 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">三、数据存储与安全</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            <strong>存储位置</strong>：所有用户数据存储于中国境内的服务器。
            我们不向境外传输含有个人信息的数据，符合 PIPL 第三十六条要求。
          </li>
          <li>
            <strong>传输加密</strong>：客户端与服务器之间的所有通信均通过 TLS 1.3 加密传输。
          </li>
          <li>
            <strong>访问控制</strong>：采用 RBAC 最小权限原则，仅允许经授权的服务账号
            访问必要的数据表。内部 API 密钥加密存储，定期轮换。
          </li>
          <li>
            <strong>密码安全</strong>：用户密码经 bcrypt 哈希处理后存储，
            平台无法还原明文密码。
          </li>
          <li>
            <strong>数据保留</strong>：账户注销后，个人信息将在 30 个自然日内从生产系统删除，
            备份数据将在 90 个自然日内完成清理。
          </li>
        </ul>
      </section>

      {/* Section 4 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">四、您的权利</h2>
        <p className="mb-2 text-sm leading-relaxed">
          依据《个人信息保护法》第四十四至四十七条，您对自己的个人信息享有以下权利：
        </p>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed">
          <li>
            <strong>查阅权（第四十四条）</strong>：您可以在"账户设置 → 个人资料"中查阅
            您存储于平台的个人信息。
          </li>
          <li>
            <strong>导出权（第四十五条）</strong>：您可以在"账户设置 → 数据导出"中申请
            下载您的学习记录、提交历史等数据，格式为 JSON。
          </li>
          <li>
            <strong>更正权（第四十六条）</strong>：若您发现您的个人信息不准确，
            可在"账户设置 → 个人资料"中直接修改，或联系我们协助更正。
          </li>
          <li>
            <strong>删除权（第四十七条）</strong>：您可以在"账户设置 → 账户安全"中申请
            注销账户并删除全部个人数据。若存在法律规定的保留义务，
            我们会在保留期届满后立即删除。
          </li>
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          如需行使上述权利或有任何疑问，请通过下方联系方式与我们联系。
          我们将在 15 个工作日内答复。
        </p>
      </section>

      {/* Section 5 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">五、数据共享</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            <strong>不出售个人信息</strong>：我们不会向任何第三方出售、出租或以其他
            商业目的共享您的个人信息。
          </li>
          <li>
            <strong>AI 服务商</strong>：我们使用阿里云百炼（通义千问系列）提供 AI 批改
            和问答服务。向 AI 服务发送的数据在发送前经过脱敏处理，
            去除 student_id、时间戳和代码注释中的个人标识，
            仅保留与学习任务直接相关的内容。AI 服务商依据数据处理协议，
            不得将脱敏数据用于训练其商业模型。
          </li>
          <li>
            <strong>对象存储</strong>：用户上传的资源文件存储于华为云 OBS（境内节点），
            华为云作为数据处理者，不对文件内容进行独立分析。
          </li>
          <li>
            <strong>法律要求</strong>：在法律法规要求或司法机关依法要求的情况下，
            我们可能依规提供必要信息，并在法律允许的范围内通知您。
          </li>
        </ul>
      </section>

      {/* Section 6 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">六、Cookie 使用</h2>
        <p className="mb-2 text-sm leading-relaxed">
          本平台仅使用功能性会话 Cookie，不使用任何追踪 Cookie 或第三方广告 Cookie。
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            <strong>access_token</strong>（HttpOnly, Secure）：用于维持登录会话，
            关闭浏览器后失效。
          </li>
          <li>
            <strong>refresh_token</strong>（HttpOnly, Secure）：用于无感刷新访问令牌，
            有效期 7 天，续签后重置。
          </li>
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          我们不使用 Google Analytics、Meta Pixel 或任何其他第三方统计脚本。
          您可以在浏览器设置中清除 Cookie，但这将导致您的登录状态失效。
        </p>
      </section>

      {/* Section 7 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">七、政策变更</h2>
        <p className="text-sm leading-relaxed">
          若本隐私政策发生重大变更，我们将在变更生效前至少 15 天通过平台内通知或邮件
          向您告知。继续使用平台即表示您接受更新后的政策。
          若您不接受变更内容，请在变更生效前停止使用并申请注销账户。
        </p>
      </section>

      {/* Section 8 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">八、联系方式</h2>
        <p className="text-sm leading-relaxed">
          如对本隐私政策有任何疑问，或需要行使您的个人信息权利，请联系：
        </p>
        <address className="mt-2 not-italic text-sm leading-relaxed text-gray-700">
          隐私事务邮箱：
          <a
            href="mailto:privacy@python-data-nexus.edu"
            className="text-orange-600 hover:underline"
          >
            privacy@python-data-nexus.edu
          </a>
          <br />
          响应时限：15 个工作日
        </address>
      </section>

      <p className="mt-10 text-xs text-gray-400">
        生效日期：2026-01-01 &nbsp;|&nbsp; 版本：1.0
      </p>
    </div>
  );
}

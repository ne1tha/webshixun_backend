export const metadata = {
  title: "服务条款 | Python 数据学习平台",
  description: "python-data-nexus 平台服务条款，说明使用本平台的权利与义务。",
};

export default function TermsOfServicePage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 text-gray-800">
      <h1 className="mb-2 text-3xl font-bold tracking-tight text-gray-900">服务条款</h1>
      <p className="mb-8 text-sm text-gray-500">
        生效日期：2026-01-01 &nbsp;|&nbsp; 版本：1.0
      </p>

      <p className="mb-6 text-sm leading-relaxed">
        本服务条款（"条款"）适用于 python-data-nexus 智慧教育平台（以下简称"本平台"）。
        注册或使用本平台即表示您已阅读并同意本条款的全部内容。
        如您不同意，请停止使用本平台。
      </p>

      {/* Section 1 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">一、平台使用协议</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            本平台面向在校学生和教师开放，账号实名注册，一人一号。
          </li>
          <li>
            您须对账户内发生的所有活动负责，不得将账号转让或出借给他人使用。
          </li>
          <li>
            您须如实填写注册信息，不得冒充他人或使用虚假身份。
          </li>
          <li>
            本平台服务面向中华人民共和国境内用户提供，您承诺遵守中国法律法规。
          </li>
          <li>
            本平台保留在通知用户后修改服务功能、界面或流程的权利。
          </li>
        </ul>
      </section>

      {/* Section 2 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">二、用户行为规范</h2>
        <p className="mb-2 text-sm leading-relaxed">
          使用本平台时，您不得从事以下行为：
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            <strong>抄袭或学术不端</strong>：提交他人代码、作业或报告并声称为自己原创；
            使用 AI 工具生成作答内容但未按平台要求注明来源（具体要求以课程说明为准）。
          </li>
          <li>
            <strong>恶意内容</strong>：上传包含病毒、木马或其他恶意程序的文件；
            发布违法、歧视、骚扰或侵权内容；传播虚假信息。
          </li>
          <li>
            <strong>系统滥用</strong>：对平台服务器进行爬取、压测、逆向工程或
            任何形式的安全攻击；绕过访问控制或权限系统。
          </li>
          <li>
            <strong>隐私侵犯</strong>：未经他人同意，收集、传播或公开其他用户的个人信息。
          </li>
          <li>
            <strong>商业滥用</strong>：将平台内容或数据用于商业目的，
            包括但不限于出售、转授权或用于训练商业 AI 模型。
          </li>
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          违反上述规范的账户可能被暂停或永久封禁，情节严重者本平台保留依法追究责任的权利。
        </p>
      </section>

      {/* Section 3 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">三、知识产权</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed">
          <li>
            <strong>平台内容</strong>：本平台提供的课程材料、题目、系统设计和软件代码
            的知识产权归本平台所有，未经书面授权不得复制、传播或用于商业用途。
          </li>
          <li>
            <strong>用户上传内容</strong>：您上传至本平台的学习资源、笔记和代码的
            原始知识产权归您本人所有。通过上传，您授予本平台一项非独占、
            免版税、可再授权的许可，用于在本平台内展示、分发（经教师审核后）
            和提供给其他用户学习使用。此许可在您删除内容后终止，
            但平台有权保留在删除前已生成的匿名化分析数据。
          </li>
          <li>
            <strong>代码提交</strong>：您在作业或练习中提交的代码归您所有。
            本平台仅将其用于批改和学情分析，不会将其公开或转让给第三方。
          </li>
        </ul>
      </section>

      {/* Section 4 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">四、服务变更与中止</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>
            本平台可能因系统维护、功能升级或业务调整，定期或不定期中断服务。
            计划内停机将提前 24 小时通过平台通知告知。
          </li>
          <li>
            因不可抗力（包括但不限于自然灾害、政策变化、第三方服务中断）
            导致的服务中断，本平台不承担赔偿责任。
          </li>
          <li>
            本平台保留在提前 30 天通知用户后终止全部服务的权利。
            终止前，用户可导出自己的数据。
          </li>
          <li>
            因用户违反本条款而被封禁的账户，不享有数据导出权利。
          </li>
        </ul>
      </section>

      {/* Section 5 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">五、免责条款</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed">
          <li>
            <strong>学习结果</strong>：本平台提供学习工具和内容，但不对用户的考试成绩、
            就业结果或其他学习成效作出任何保证。
          </li>
          <li>
            <strong>AI 辅助功能</strong>：平台的 AI 批改、问答和推荐功能基于概率模型，
            可能存在误判。AI 反馈仅供参考，不构成最终评分依据，最终成绩以教师判定为准。
          </li>
          <li>
            <strong>用户内容</strong>：平台对用户上传内容进行审核，但无法保证所有内容
            完全准确、合规。用户需自行判断所阅读内容的适用性，
            平台不对用户依赖他人上传内容造成的损失承担责任。
          </li>
          <li>
            <strong>间接损失</strong>：在法律允许的最大范围内，本平台对使用或无法使用
            本服务导致的间接损失、利润损失或数据丢失不承担赔偿责任。
          </li>
        </ul>
      </section>

      {/* Section 6 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">六、争议解决</h2>
        <p className="text-sm leading-relaxed">
          本条款的签订、履行和解释均适用中华人民共和国法律。
          因本条款或平台使用产生的争议，双方应首先协商解决；
          协商不成的，提交平台注册地有管辖权的人民法院诉讼解决。
        </p>
      </section>

      {/* Section 7 */}
      <section className="mb-8">
        <h2 className="mb-3 text-xl font-semibold text-gray-900">七、联系方式</h2>
        <p className="text-sm leading-relaxed">
          对本条款有任何疑问，请联系：
        </p>
        <address className="mt-2 not-italic text-sm leading-relaxed text-gray-700">
          服务支持邮箱：
          <a
            href="mailto:privacy@python-data-nexus.edu"
            className="text-orange-600 hover:underline"
          >
            privacy@python-data-nexus.edu
          </a>
        </address>
      </section>

      <p className="mt-10 text-xs text-gray-400">
        生效日期：2026-01-01 &nbsp;|&nbsp; 版本：1.0
      </p>
    </div>
  );
}

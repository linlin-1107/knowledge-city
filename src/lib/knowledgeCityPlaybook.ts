// 与 docs/zhulong-playbook.md 同源摘要（Vite 以 ?raw 内联，勿与 Rust include_str 内容长期分叉）
import playbookRaw from '../../docs/zhulong-playbook.md?raw'

/** 是否像「新手向」提问（离线或 API 失败时用内置摘要回答） */
export function isZhulongOnboardingQuestion(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  return /怎么用|如何使用|使用说明|新手|入门|教程|第一次|快速开始|不会用|帮助|指引|操作步骤/i.test(
    t,
  )
}

/** 取手册中「一页纸」部分（首个 --- 之前），并附桌面壳提示 */
export function getZhulongOnboardingFallbackReply(): string {
  const blocks = playbookRaw.split(/\n---\n/)
  const head = (blocks[0] ?? playbookRaw).trim()
  const tail =
    '\n\n——\n（以上摘自应用内置《事实手册》摘要。绑定目录、导入与检索等完整能力请在终端运行 `npm run desktop:dev` 使用桌面壳。）'
  return `${head}${tail}`
}

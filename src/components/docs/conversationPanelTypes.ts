/** 话题详情顶部 / 空态展示的关联批注摘要。 */
export type TopicAnnotationRef = {
  id: string
  /** 截断后的正文预览 */
  preview: string
  status?: string
}

/** 聊天窗口顶部展示的关联资源。 */
export type TopicResourceRef = {
  type: string
  id: string
  title: string
  subtitle?: string
  href?: string
  status?: string
}

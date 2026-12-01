/** 聊天窗口顶部展示的关联资源。 */
export type TopicResourceRef = {
  type: string
  id: string
  title: string
  subtitle?: string
  href?: string
  confirmed?: boolean
  status?: 'decision_pending' | 'ready' | 'accepted' | 'rejected' | 'superseded'
}

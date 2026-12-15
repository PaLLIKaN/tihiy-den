export type Priority = 'LOW' | 'NORMAL' | 'HIGH'
export type MediaKind = 'BOOK' | 'MOVIE' | 'SERIES'
export type MediaStatus = 'PLANNED' | 'IN_PROGRESS' | 'DONE'
export type Entry = {
  id: string
  title: string
  details: string
  date: string
  time: string
  kind: 'TASK' | 'EVENT'
  done: boolean
  priority: Priority
  dueDate: string
  dueTime: string
}
export type Thought = {
  id: string
  title: string
  text: string
  createdAt: number
  updatedAt: number
}
export type Media = {
  id: string
  kind: MediaKind
  title: string
  creator: string
  status: MediaStatus
  thoughts: string
  cover: string
  updatedAt: number
}
export type Diary = { entries: Entry[]; thoughts: Thought[]; media: Media[] }

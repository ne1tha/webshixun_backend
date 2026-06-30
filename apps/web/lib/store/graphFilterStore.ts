import { create } from 'zustand'

export type ViewMode = 'bloom' | 'mastery'

interface GraphFilterState {
  layoutMode: 'dagre' | 'force'
  selectedNodeId: string | null
  bloomFilter: string[]
  searchQuery: string
  viewMode: ViewMode
  setLayout: (mode: 'dagre' | 'force') => void
  selectNode: (id: string | null) => void
  toggleBloomFilter: (nodeId: string) => void
  setSearch: (query: string) => void
  setViewMode: (mode: ViewMode) => void
}

export const useGraphFilterStore = create<GraphFilterState>((set, get) => ({
  layoutMode: 'dagre',
  selectedNodeId: null,
  bloomFilter: [],
  searchQuery: '',
  viewMode: 'bloom',

  setLayout: (layoutMode) => set({ layoutMode }),
  selectNode: (selectedNodeId) => set({ selectedNodeId }),
  toggleBloomFilter: (nodeId) => {
    const current = get().bloomFilter
    set({
      bloomFilter: current.includes(nodeId)
        ? current.filter((id) => id !== nodeId)
        : [...current, nodeId],
    })
  },
  setSearch: (searchQuery) => set({ searchQuery }),
  setViewMode: (viewMode) => set({ viewMode }),
}))

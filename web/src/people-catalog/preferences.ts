import { catalogOwner } from './store'

export type GallerySort='name'|'young'|'old'|'visited'|'updated'|'photos'|'works'|'favorite'
export type PersonGalleryPreferences={
  selectedRegion:string;selectedCategory:string;sortBy:GallerySort;sortDirection:'asc'|'desc'
  photoFilter:string;favoritesOnly:boolean;columnCount:number;searchText:string;advancedFilterExpanded:boolean
  scrollPosition:number;anchorId?:string;anchorOffset?:number;lastPersonId?:string;lastPersonTab?:string
}
type Stored={region:string;favorites:boolean;views:Record<string,PersonGalleryPreferences>;tabs:Record<string,string>}
const key=()=>'wp-person-gallery-v1:'+catalogOwner.value
function read():Stored{
  try {const data=JSON.parse(localStorage.getItem(key()) || 'null');if(data?.views && data.tabs) return data} catch { /* 設定可能已損毀 */ }
  return {region:'',favorites:false,views:{},tabs:{}}
}
function write(value:Stored){try{localStorage.setItem(key(),JSON.stringify(value))}catch{ /* 裝置儲存空間不足 */ }}
export function galleryScope(){const saved=read();return {region:saved.region,favorites:saved.favorites}}
export function galleryPreferences(region:string,favorites:boolean):PersonGalleryPreferences{
  const columns=Number(localStorage.getItem('wp-people-columns'))
  const defaults={selectedRegion:region,selectedCategory:'',sortBy:'name' as const,sortDirection:'asc' as const,
    photoFilter:'',favoritesOnly:favorites,columnCount:[2,3,4].includes(columns) ? columns : 3,
    searchText:'',advancedFilterExpanded:false,scrollPosition:0}
  return {...defaults,...read().views[favorites?'favorites':region || 'all']}
}
export function saveGalleryPreferences(view:PersonGalleryPreferences){
  const state=read()
  state.region=view.selectedRegion;state.favorites=view.favoritesOnly
  const region=view.favoritesOnly?'favorites':view.selectedRegion || 'all'
  state.views[region]={...view,lastPersonTab:view.lastPersonId ? state.tabs[view.lastPersonId] : view.lastPersonTab}
  write(state)
}
export function personTab(id:string){return read().tabs[id]}
export function savePersonTab(id:string,tab:string){
  const state=read()
  state.tabs[id]=tab
  const current=state.views[state.favorites?'favorites':state.region || 'all']
  if (current) {current.lastPersonId=id;current.lastPersonTab=tab}
  write(state)
}

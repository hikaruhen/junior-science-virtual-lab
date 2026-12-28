export interface Lab {
  id: string
  folder: string
  chapter: string
  title: string
  topics: [string, string][]
}

export const labs: Lab[] = [
  { id:'M14', folder:'lever', chapter:'九上 · 第 2 章', title:'力矩與槓桿', topics:[
    ['力臂與力矩','[data-mode="force"]'], ['槓桿與砝碼','[data-mode="weights"]']
  ]},
  { id:'M15', folder:'energy', chapter:'九上 · 第 3 章', title:'功與能、簡單機械', topics:[
    ['功','work/work2d'], ['動能比較','energy/compare'], ['落下與拋體','energy/fall'],
    ['彈簧儲能','spring/spring'], ['力學能守恆','conserve/pendulum'], ['阻力與熱能','conserve/damped'],
    ['斜面','machines/incline'], ['槓桿','machines/lever'], ['滑輪組','machines/pulley'], ['輪軸','machines/wheel']
  ]},
  { id:'M16', folder:'charge', chapter:'九上 · 第 4 章', title:'靜電與庫倫定律', topics:[
    ['靜電','#staticTab'], ['自由操作','#inductionTab'], ['庫倫定律','#coulombTab'], ['測驗模式','#quizTab']
  ]},
  { id:'M17', folder:'circuit', chapter:'九上 · 第 4 章', title:'電路遊樂場', topics:[
    ['電路遊樂場','[data-module="circuit"]']
  ]},
  { id:'M18', folder:'circuit', chapter:'九下 · 第 1 章', title:'電流熱效應與用電安全', topics:[
    ['電流熱效應與用電安全','[data-module="heat"]']
  ]},
  { id:'M19', folder:'chemistry', chapter:'九下 · 第 1 章', title:'電化學', topics:[
    ['鋅銅電池','[data-mode="cell"]'], ['電解水','[data-mode="water"]'], ['電解硫酸銅','[data-mode="copper"]'],
    ['電鍍','[data-mode="plate"]'], ['生活電池','[data-mode="batteries"]']
  ]},
  { id:'M20', folder:'magnet', chapter:'九下 · 第 2 章', title:'電與磁', topics:[
    ['磁鐵與磁場','[data-tab="2-1"]'], ['電流磁效應','[data-tab="2-2"]'],
    ['磁力與電動機','[data-tab="2-3"]'], ['電磁感應','[data-tab="2-4"]']
  ]}
]

export function labLink(lab: Lab, index: number) {
  return '?unit=' + lab.id + '&sub=' + (index + 1)
}

// Each original tool owns its state. Use its own controls to enter a lesson.
export function enterTopic(doc: Document, lab: Lab, index: number) {
  const target = lab.topics[index][1]
  if (lab.folder === 'energy') {
    const [group, mode] = target.split('/')
    for (const [id, value] of [['group',group],['mode',mode]]) {
      const select = doc.querySelector<HTMLSelectElement>('#'+id)!
      if (select.value !== value) {
        select.value = value
        select.dispatchEvent(new Event('change', { bubbles:true }))
      }
    }
  } else {
    const button = doc.querySelector<HTMLButtonElement>(target)!
    if (!button.matches('.active,[aria-selected="true"]')) button.click()
  }
}

export function currentTopic(doc: Document, lab: Lab) {
  const choices = labs.filter(item => item.folder === lab.folder)
  for (const item of choices) {
    const index = item.topics.findIndex(([,target]) => item.folder === 'energy'
      ? target.split('/')[1] === doc.querySelector<HTMLSelectElement>('#mode')?.value
      : doc.querySelector(target)?.matches('.active,[aria-selected="true"]'))
    if (index >= 0) return {lab:item,index}
  }
  return null
}

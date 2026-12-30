// Pure cosmetic character metadata shared by the browser and authoritative server.
export const CHARACTERS=Object.freeze([
 Object.freeze({id:'bomber',name:'Default Bomber',colors:Object.freeze(['#48e6cf','#ff6d53','#fad35a','#9e9eff']),labelHeight:1.27}),
 Object.freeze({id:'frost',name:'Frost Bomber',colors:Object.freeze(['#bf253b','#159c9c','#e2a83e','#9266d7']),labelHeight:1.38}),
 Object.freeze({id:'runner',name:'Ice Runner',colors:Object.freeze(['#3f8eb1','#db7847','#4eac76','#9873d4']),labelHeight:1.42}),
 Object.freeze({id:'mimic',name:'Gift Mimic',colors:Object.freeze(['#9e1d43','#2476c6','#24945d','#8752c2']),labelHeight:1.01})
])
const definitions=new Map(CHARACTERS.map(c=>[c.id,c]))
export const characterId=value=>definitions.has(value)?value:'bomber'
export const characterInfo=value=>definitions.get(characterId(value))
export const characterVariant=value=>Number.isInteger(value)&&value>=0&&value<4?value:0
export const characterColor=(id,variant)=>characterInfo(id).colors[characterVariant(variant)]
// Keep each appearance distinct within a room. Never change an existing
// player's color when another player joins or leaves.
export function freeVariant(id,members,preferred){
 const used=new Set(members.filter(p=>characterId(p.characterId)===id).map(p=>characterVariant(p.variant)))
 if(Number.isInteger(preferred)&&preferred>=0&&preferred<4&&!used.has(preferred))return preferred
 for(let variant=0;variant<4;variant++)if(!used.has(variant))return variant
 return 0 // the server caps a room at four total actors
}

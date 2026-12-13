import {StyleSheet} from 'react-native'

const light = {
  bg:'#F7F6F4', card:'#FFFFFF', text:'#261E20', muted:'#72686B', border:'#E8E2E1',
  red:'#B61631', primary:'#BC1630', tint:'#FCEBED', green:'#137455', greenBg:'#E0F3EB', ink:'#FFFFFF'
}
const dark = {
  bg:'#151315', card:'#232123', text:'#F9F4F2', muted:'#BEB6B7', border:'#393536',
  red:'#FF8896', primary:'#B91432', tint:'#40242B', green:'#8AE1BC', greenBg:'#163930', ink:'#FFFFFF'
}

function make(c) {
  return StyleSheet.create({
    base:{flex:1,backgroundColor:c.bg},
    row:{flexDirection:'row',alignItems:'center',gap:8},
    flex:{flex:1,minWidth:0},
    top:{minHeight:62,paddingHorizontal:16,paddingVertical:8,flexDirection:'row',gap:10,alignItems:'center',borderBottomColor:c.border,borderBottomWidth:StyleSheet.hairlineWidth},
    brand:{fontSize:20,fontWeight:'800',letterSpacing:-0.6,color:c.text},
    heading:{fontSize:26,fontWeight:'800',lineHeight:35,color:c.text,letterSpacing:-0.6},
    subtitle:{fontSize:17,fontWeight:'700',color:c.text,lineHeight:25},
    text:{fontSize:16,lineHeight:25,color:c.text},
    soft:{fontSize:14,lineHeight:21,color:c.muted},
    small:{fontSize:13,lineHeight:19,color:c.muted},
    accent:{color:c.red,fontWeight:'600'},
    label:{fontSize:12,fontWeight:'700',color:c.red,letterSpacing:1.8},
    on:{fontSize:12,fontWeight:'600',paddingHorizontal:9,paddingVertical:5,backgroundColor:c.greenBg,color:c.green,borderRadius:12,overflow:'hidden'},
    icon:{width:37,height:37,borderRadius:11},
    area:{flexGrow:1,padding:18,gap:14,maxWidth:760,width:'100%',alignSelf:'center'},
    card:{padding:16,backgroundColor:c.card,borderColor:c.border,borderWidth:StyleSheet.hairlineWidth,borderRadius:20,gap:10},
    tinted:{padding:14,backgroundColor:c.tint,borderRadius:16,gap:6},
    hero:{width:110,height:110,borderRadius:32,alignSelf:'center',marginBottom:8},
    center:{alignItems:'center',gap:10,paddingVertical:20},
    badge:{backgroundColor:c.tint,borderRadius:11,width:32,height:32,alignItems:'center',justifyContent:'center'},
    button:{minHeight:46,borderRadius:15,paddingHorizontal:15,paddingVertical:10,alignItems:'center',justifyContent:'center',backgroundColor:c.card,borderWidth:1,borderColor:c.border},
    buttonText:{fontSize:15,fontWeight:'600',color:c.text,textAlign:'center'},
    primary:{backgroundColor:c.primary,borderColor:c.primary},
    primaryText:{color:c.ink},
    link:{backgroundColor:'transparent',borderColor:'transparent',paddingHorizontal:4,minHeight:44},
    linkText:{color:c.red},
    selected:{borderColor:c.red,backgroundColor:c.tint},
    compact:{minHeight:42,paddingHorizontal:11,paddingVertical:7,borderRadius:13},
    list:{backgroundColor:c.card,borderRadius:20,overflow:'hidden'},
    entry:{flexDirection:'row',gap:12,alignItems:'center',paddingHorizontal:16,paddingVertical:16,minHeight:73,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border},
    chevron:{fontSize:22,color:c.muted},
    dot:{width:8,height:8,borderRadius:4,backgroundColor:c.red},
    user:{alignSelf:'flex-end',maxWidth:'90%',backgroundColor:c.tint,borderRadius:20,borderBottomRightRadius:6,paddingHorizontal:15,paddingVertical:11},
    chat:{gap:11,paddingBottom:10},
    file:{padding:13,borderWidth:StyleSheet.hairlineWidth,borderRadius:14,borderColor:c.border,backgroundColor:c.bg},
    input:{maxHeight:108,minHeight:48,fontSize:16,lineHeight:22,paddingVertical:12,paddingHorizontal:12,color:c.text,textAlignVertical:'top'},
    dock:{padding:10,paddingTop:6,gap:6,backgroundColor:c.card,borderColor:c.border,borderWidth:StyleSheet.hairlineWidth,borderRadius:22,marginHorizontal:10,marginBottom:8},
    chooser:{flex:1,minWidth:0,minHeight:44,justifyContent:'center',paddingHorizontal:7},
    backdrop:{flex:1,backgroundColor:'rgba(13,8,10,0.43)',justifyContent:'flex-end'},
    sheet:{paddingHorizontal:20,paddingTop:20,borderTopLeftRadius:26,borderTopRightRadius:26,maxHeight:'88%',maxWidth:760,width:'100%',alignSelf:'center',gap:13,backgroundColor:c.bg},
    wrap:{flexDirection:'row',gap:8,flexWrap:'wrap',alignItems:'center'},
    preview:{fontSize:15,lineHeight:23,color:c.text},
    code:{fontSize:33,color:c.red,letterSpacing:5,fontWeight:'700',fontVariant:['tabular-nums']},
    camera:{flex:1,backgroundColor:'#151315',alignItems:'center',justifyContent:'center',padding:20,gap:20},
    frame:{width:'100%',maxWidth:340,aspectRatio:1,borderRadius:32,borderWidth:3,borderColor:'#FF5367',overflow:'hidden'},
    white:{fontSize:17,fontWeight:'600',textAlign:'center',color:'#FFFFFF'}
  })
}
export const themes={light:{s:make(light),c:light},dark:{s:make(dark),c:dark}}

/**
 * 火山引擎真人音色列表（仅已授权可用）
 *
 * 已通过实际调用确认全部授权可用（2026-07-15 测试）
 * jupiter 系列（端到端实时语音大模型O版本）未授权，已排除
 *
 * 推荐等级：
 *   2 = 强烈推荐（对话场景优化，最自然）
 *   1 = 推荐（通用场景，自然流畅）
 *   0 = 普通（可选）
 *
 * 来源：https://www.volcengine.com/docs/6561/1257544
 */

export const VOICE_LIST = {
  female: [
    // 对话场景优化（最推荐用于播客）
    {
      name: '魅力苏菲',
      voice: 'zh_female_sophie_conversation_wvae_bigtts',
      desc: '对话场景优化，最自然真实，适合播客',
      cat: 'conversation',
      catLabel: '对话',
      recommend: 2,
    },

    // mars 系列（通用场景，自然流畅）
    {
      name: '灿灿',
      voice: 'zh_female_cancan_mars_bigtts',
      desc: '通用场景，自然流畅，支持中英文',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 1,
    },
    {
      name: '知性女声',
      voice: 'zh_female_zhixingnvsheng_mars_bigtts',
      desc: '知性风格，沉稳大气，适合深度内容',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 1,
    },
    {
      name: '清新女声',
      voice: 'zh_female_qingxinnvsheng_mars_bigtts',
      desc: '清新自然，日常对话感',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '甜美桃子',
      voice: 'zh_female_tianmeitaozi_mars_bigtts',
      desc: '甜美亲切，活泼风格',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: 'Vivi (mars)',
      voice: 'zh_female_vv_mars_bigtts',
      desc: 'Vivi的mars版本，比2.0更自然',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },

    // moon 系列（亲切甜美）
    {
      name: '邻家女孩',
      voice: 'zh_female_linjianvhai_moon_bigtts',
      desc: '邻家亲切感，自然不刻意',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '亲切女声',
      voice: 'zh_female_qinqienvsheng_moon_bigtts',
      desc: '亲切温和，日常感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '开朗姐姐',
      voice: 'zh_female_kailangjiejie_moon_bigtts',
      desc: '开朗大方，活力感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '清澈梓梓',
      voice: 'zh_female_qingchezizi_moon_bigtts',
      desc: '清澈纯净，年轻感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '甜美小源',
      voice: 'zh_female_tianmeixiaoyuan_moon_bigtts',
      desc: '甜美元气，少女感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '甜美悦悦',
      voice: 'zh_female_tianmeiyueyue_moon_bigtts',
      desc: '甜美温柔',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '心灵鸡汤',
      voice: 'zh_female_xinlingjitang_moon_bigtts',
      desc: '治愈温暖，电台感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },

    // 2.0 uranus 系列（最新但偏AI感）
    {
      name: 'Vivi 2.0',
      voice: 'zh_female_vv_uranus_bigtts',
      desc: '2.0版本，音质清晰但偏AI感',
      cat: 'uranus',
      catLabel: '2.0',
      recommend: 0,
    },
    {
      name: '小何 2.0',
      voice: 'zh_female_xiaohe_uranus_bigtts',
      desc: '2.0版本，亲切但偏AI感',
      cat: 'uranus',
      catLabel: '2.0',
      recommend: 0,
    },
  ],
  male: [
    // 对话场景优化（最推荐用于播客）
    {
      name: '快乐小东',
      voice: 'zh_male_xudong_conversation_wvae_bigtts',
      desc: '★强烈推荐 对话场景优化，最自然真实，适合播客',
      cat: 'conversation',
      catLabel: '对话',
      recommend: 2,
    },

    // moon 系列（亲切自然，适合播客）
    {
      name: '深夜播客',
      voice: 'zh_male_shenyeboke_moon_bigtts',
      desc: '★推荐 播客专用音色，深夜电台感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 1,
    },
    {
      name: '渊博小叔',
      voice: 'zh_male_yuanboxiaoshu_moon_bigtts',
      desc: '★推荐 知识感强，适合深度内容解读',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 1,
    },
    {
      name: '温暖阿虎',
      voice: 'zh_male_wennuanahu_moon_bigtts',
      desc: '★推荐 温暖沉稳，自然不刻意',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 1,
    },
    {
      name: '阳光青年 (moon)',
      voice: 'zh_male_yangguangqingnian_moon_bigtts',
      desc: '阳光自然，日常对话感',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '解说小明',
      voice: 'zh_male_jieshuoxiaoming_moon_bigtts',
      desc: '解说风格，信息传递清晰',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '邻家男孩',
      voice: 'zh_male_linjiananhai_moon_bigtts',
      desc: '邻家亲切感，自然不刻意',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '少年梓辛',
      voice: 'zh_male_shaonianzixin_moon_bigtts',
      desc: '少年感，年轻活力',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '浩宇小哥',
      voice: 'zh_male_haoyuxiaoge_moon_bigtts',
      desc: '青岛口音，接地气',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },
    {
      name: '京腔侃爷',
      voice: 'zh_male_jingqiangkanye_moon_bigtts',
      desc: '北京口音，侃爷风格',
      cat: 'moon',
      catLabel: 'Moon',
      recommend: 0,
    },

    // mars 系列（通用场景）
    {
      name: '阳光阿辰',
      voice: 'zh_male_qingyiyuxuan_mars_bigtts',
      desc: '阳光自然，通用场景',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '温柔小哥',
      voice: 'zh_male_wenrouxiaoge_mars_bigtts',
      desc: '温柔平和，娓娓道来',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '清爽男大',
      voice: 'zh_male_qingshuangnanda_mars_bigtts',
      desc: '清爽大学生感',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '儒雅男友 (emo)',
      voice: 'zh_male_ruyayichen_emo_v2_mars_bigtts',
      desc: '儒雅斯文，多情感支持',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '俊朗男友 (emo)',
      voice: 'zh_male_junlangnanyou_emo_v2_mars_bigtts',
      desc: '俊朗阳光，多情感支持',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '阳光青年 (emo)',
      voice: 'zh_male_yangguangqingnian_emo_v2_mars_bigtts',
      desc: '阳光活力，多情感支持',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },
    {
      name: '深夜播客 (mars emo)',
      voice: 'zh_male_shenyeboke_emo_v2_mars_bigtts',
      desc: '播客风格，多情感支持',
      cat: 'mars',
      catLabel: 'Mars',
      recommend: 0,
    },

    // 2.0 uranus 系列（最新但偏AI感）
    {
      name: '云舟 2.0',
      voice: 'zh_male_m191_uranus_bigtts',
      desc: '2.0版本，音质清晰但偏AI感',
      cat: 'uranus',
      catLabel: '2.0',
      recommend: 0,
    },
    {
      name: '小天 2.0',
      voice: 'zh_male_taocheng_uranus_bigtts',
      desc: '2.0版本，沉稳但偏AI感',
      cat: 'uranus',
      catLabel: '2.0',
      recommend: 0,
    },
  ],
};

/**
 * 打印音色列表（命令行用）
 */
export function printVoiceList(gender) {
  const list = VOICE_LIST[gender];
  if (!list) return;

  const genderLabel = gender === 'female' ? '女声' : '男声';
  console.log(`\n可用${genderLabel}音色（共 ${list.length} 个）：`);
  console.log('-'.repeat(80));
  list.forEach((v, i) => {
    const num = String(i + 1).padStart(2);
    const name = v.name.padEnd(14);
    const star = v.recommend === 2 ? '★强推 ' : v.recommend === 1 ? '★推荐 ' : '       ';
    console.log(`  ${num}. ${star}${name} | ${v.desc}`);
  });
  console.log('-'.repeat(80));
}

/**
 * 命令行交互式选择音色
 * @param {string} gender - 'female' 或 'male'
 * @param {Interface} rl - readline 接口
 * @returns {Promise<string>} voice_type
 */
export async function selectVoice(gender, rl) {
  const list = VOICE_LIST[gender];
  printVoiceList(gender);

  while (true) {
    const answer = await new Promise(resolve => {
      rl.question(`请选择${gender === 'female' ? '女声' : '男声'}编号 (1-${list.length})，或直接输入 voice_type：`, resolve);
    });

    const trimmed = answer.trim();

    // 空输入 → 用默认
    if (!trimmed) {
      const def = gender === 'female'
        ? (process.env.VOLC_VOICE_FEMALE || list[0].voice)
        : (process.env.VOLC_VOICE_MALE || list[0].voice);
      console.log(`  使用默认音色: ${def}\n`);
      return def;
    }

    // 数字 → 从列表选
    const num = parseInt(trimmed, 10);
    if (!isNaN(num) && num >= 1 && num <= list.length) {
      const selected = list[num - 1];
      console.log(`  已选择: ${selected.name} (${selected.voice})\n`);
      return selected.voice;
    }

    // 否则当作 voice_type 直接用
    console.log(`  使用自定义音色: ${trimmed}\n`);
    return trimmed;
  }
}

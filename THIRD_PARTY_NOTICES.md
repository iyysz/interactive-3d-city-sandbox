# 第三方素材与署名

Kyrie 的 AI 实验室以 AGPL-3.0-only 发布本项目的原创软件。下表列出沙盘内随作品分发的第三方数据、摄影和代码的各自许可。导出 HTML、调整模型或分享离线副本时，请保留对应署名、来源、改动说明和随附的许可。摄影师姓名与机构署名仅标识作品来源。

## 地图、地形与建筑高度

| 数据 | 在沙盘中的使用与改动 | 作者、出处与条件 |
| --- | --- | --- |
| OpenStreetMap | 裁剪并重投影建筑、道路、水系、地块和地名，简化矢量面、合并楼高。含 OSM 的改编数据库按 ODbL 1.0 提供。源码中的城市几何、压缩图层和 JSON 可读取、提取或重建。 | © OpenStreetMap contributors · [来源与署名](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) · [Geofabrik 中国提取](https://download.geofabrik.de/asia/china.html) |
| GeoNames | 从中国全量地名裁出费县县界内的居民点，补上 OSM 没有的村名。800 米内同名的不重复放入。 | © GeoNames · [GeoNames](https://www.geonames.org/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Sentinel-2 L2A | 多时相真彩色地表经去云、拼接、裁剪、重投影和调色，用于近景与远景贴图。深圳使用 2026 年数据，上海和杭州使用 2025–2026 年数据。 | Contains modified Copernicus Sentinel data 2025–2026. [Sentinel 数据使用条件](https://ewds.climate.copernicus.eu/licences/ec-sentinel) |
| Copernicus DEM GLO-30 | 裁剪、重采样和三角化生成城市起伏、远景山体。费县全县另重采样为 30 米共边瓦片和 240 米概览，垂直基准保持 EGM2008。 | [GLO-30 数据说明](https://doi.org/10.5270/ESA-c5d3d65) · [Copernicus 授权原文](licenses/Copernicus-DEM.pdf) · 详见下方致谢 |
| ESA WorldCover 2021 v200 | 裁剪并汇总原有地类，指导水陆、树种、草地和地表分区。 | © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Zanaga et al., 2022. [数据 DOI](https://doi.org/10.5281/zenodo.7254221) · [CC BY 4.0 及署名说明](https://esa-worldcover.org/en/data-access) |
| CNBH-10 m | 从 2020 年建筑高度栅格提取杭州、上海建筑高度估算，并与部分已有标注交叉核对。 | Wanben Wu. [CNBH-10 m](https://doi.org/10.5281/zenodo.7923866) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| CMAB v2 | 裁剪、配准逐栋屋顶与属性，在杭州、上海补充建筑轮廓和高度估算。费县演示页另裁入县界内的山东城区轮廓，重叠处让位于已有 OSM 轮廓。 | Yecheng Zhang, Huimin Zhao, Ying Long. [数据 DOI](https://doi.org/10.6084/m9.figshare.27992417.v2) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| GlobalBuildingAtlas 多边形 | 从 5° 瓦片裁出费县县界内的逐栋屋顶，补上 CMAB 城区以外的房子。楼高缺测时改用 CNBH 采样。按 CC BY-NC 4.0 仅用于非商业演示。 | Xiao Xiang Zhu, Sining Chen, Fahong Zhang, Yilei Shi, Yuanyuan Wang. [论文](https://doi.org/10.5194/essd-17-6647-2025) · [数据](https://huggingface.co/datasets/zhu-xlab/GBA.LoD1) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) |
| GHS-BUILT-H R2023A | 从 2018 年平均净建筑高度产品取样，用于杭州街区缺测区域的辅助估算。 | Martino Pesaresi, Panagiotis Politis, European Commission, Joint Research Centre. [数据与再利用条件](https://data.jrc.ec.europa.eu/dataset/85005901-3a49-48dd-9d19-6261354f56fe) |

**Copernicus DEM 致谢**  
Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.  
The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.

## 地表材质

杭州近景地表图集对以下 Poly Haven 材质进行了裁切、缩放和拼合。原素材按 [CC0 1.0](https://polyhaven.com/license) 提供。

[aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock) · [forest_ground_04](https://polyhaven.com/a/forest_ground_04) · [rock_face_03](https://polyhaven.com/a/rock_face_03) · [brown_mud](https://polyhaven.com/a/brown_mud) · [asphalt_04](https://polyhaven.com/a/asphalt_04) · [cobblestone_floor_08](https://polyhaven.com/a/cobblestone_floor_08) · [patterned_brick_floor](https://polyhaven.com/a/patterned_brick_floor) · [grass_path_2](https://polyhaven.com/a/grass_path_2)

## 地标摄影与外观参考

上海、杭州的展示面板包含缩小的实景照片。深圳的对照图将照片与模型渲染并置。部分素材经过等比缩放、裁切、色彩调整、纹理提取或用于建筑外观生成参照。摄影及其改编部分沿用逐图所列条件。以署名－相同方式共享图片为基础、对相片表达所做的裁切、组合和纹理改编部分亦按相同版本的 CC BY-SA 提供。前海国际会议中心的参考来自场馆公开资料与自建形体导向图，详见[场馆介绍](https://www.qhicc.com.cn/VenueIntroduction)。

### 深圳 · 南山

| 沙盘地标 | 摄影署名 | 原作（Wikimedia Commons） | 许可 |
| --- | --- | --- | --- |
| 大疆天空之城 | 花浅葱 | [DJI Sky City.jpg](https://commons.wikimedia.org/wiki/File:DJI_Sky_City.jpg) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| 何香凝美术馆 | Huangdan2060 | [He Xiangning Art Museum1.jpg](https://commons.wikimedia.org/wiki/File:He_Xiangning_Art_Museum1.jpg) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| 深圳大学城图书馆 | Huangdan2060 | [University Town Library of Shenzhen.jpg](https://commons.wikimedia.org/wiki/File:University_Town_Library_of_Shenzhen.jpg) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| 深圳湾文化广场 | Nan Liu | [深圳湾文化广场.jpg](https://commons.wikimedia.org/wiki/File:%E6%B7%B1%E5%9C%B3%E6%B9%BE%E6%96%87%E5%8C%96%E5%B9%BF%E5%9C%BA.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 海上世界文化艺术中心 | Mx. Granger | [海上世界文化艺术中心 1.jpg](https://commons.wikimedia.org/wiki/File:%E6%B5%B7%E4%B8%8A%E4%B8%96%E7%95%8C%E6%96%87%E5%8C%96%E8%89%BA%E6%9C%AF%E4%B8%AD%E5%BF%83_1.jpg) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| 中国华润大厦 | Charlie fong | [China Resources Headquarters by the side of shenzhen bay2020.jpg](https://commons.wikimedia.org/wiki/File:China_Resources_Headquarters_by_the_side_of_shenzhen_bay2020.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 深圳湾体育中心（春茧） | Charlie fong | [Shenzhen Bay Sports Center202012fromsouth.jpg](https://commons.wikimedia.org/wiki/File:Shenzhen_Bay_Sports_Center202012fromsouth.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 腾讯滨海大厦 | 花浅葱 | [TencentBinhaiMansion.jpg](https://commons.wikimedia.org/wiki/File:TencentBinhaiMansion.jpg) | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |

### 上海 · 浦东与外滩

| 沙盘地标 | 摄影署名 | 原作（Wikimedia Commons） | 许可 |
| --- | --- | --- | --- |
| 江海关大楼 | Onedesign23 | [Custom House Shanghai.jpg](https://commons.wikimedia.org/wiki/File:Custom_House_Shanghai.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 外滩十二号 · 原汇丰银行大楼 | ScareCriterion12 | [HSBC Building, The Bund, Dec 2017.jpg](https://commons.wikimedia.org/wiki/File:HSBC_Building,_The_Bund,_Dec_2017.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 金茂大厦 | xiquinhosilva | [Jin Mao Tower Pudong 21860-Shanghai (32939744091).jpg](https://commons.wikimedia.org/wiki/File:Jin_Mao_Tower_Pudong_21860-Shanghai_%2832939744091%29.jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| 和平饭店北楼 · 沙逊大厦 | Legolas1024 | [和平饭店北楼·华懋饭店·上海.jpg](https://commons.wikimedia.org/wiki/File:%E5%92%8C%E5%B9%B3%E9%A5%AD%E5%BA%97%E5%8C%97%E6%A5%BC%C2%B7%E5%8D%8E%E6%87%8B%E9%A5%AD%E5%BA%97%C2%B7%E4%B8%8A%E6%B5%B7.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 东方明珠广播电视塔 | Supanut Arunoprayote | [Oriental Pearl Tower 20251126.jpg](https://commons.wikimedia.org/wiki/File:Oriental_Pearl_Tower_20251126.jpg) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 上海环球金融中心 | Bechology | [Shanghai World Financial Center (March 9th 2024) (cropped2).jpg](https://commons.wikimedia.org/wiki/File:Shanghai_World_Financial_Center_%28March_9th_2024%29_%28cropped2%29.jpg) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 上海中心大厦 | Balon Greyjoy | [20191114 Shanghai Tower (2).jpg](https://commons.wikimedia.org/wiki/File:20191114_Shanghai_Tower_%282%29.jpg) | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| 外白渡桥 | kallerna | [Waibaidu Bridge Shanghai.jpg](https://commons.wikimedia.org/wiki/File:Waibaidu_Bridge_Shanghai.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

### 浙江 · 杭州

| 沙盘地标 | 摄影署名 | 原作（Wikimedia Commons） | 许可 |
| --- | --- | --- | --- |
| 保俶塔 | Siyuwj | [Baochu Pagoda, 2015-03-22 06.jpg](https://commons.wikimedia.org/wiki/File:Baochu_Pagoda,_2015-03-22_06.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 杭州市民中心 | 钉钉 | [Hangzhou citizen center 5.jpg](https://commons.wikimedia.org/wiki/File:Hangzhou_citizen_center_5.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 杭州世纪中心 · 杭州之门 | MasaneMiyaPA | [20230523杭州之门.jpg](https://commons.wikimedia.org/wiki/File:20230523%E6%9D%AD%E5%B7%9E%E4%B9%8B%E9%97%A8.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 湖心亭 · 喜清阁 | Bjoertvedt | [West Lake IMG 8761 huxin pavillion island.jpg](https://commons.wikimedia.org/wiki/File:West_Lake_IMG_8761_huxin_pavillion_island.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 雷峰塔 | xiquinhosilva | [Leifeng Pagoda 20191102.jpg](https://commons.wikimedia.org/wiki/File:Leifeng_Pagoda_20191102.jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| 六和塔 | Morio | [Liuhe Pagoda 2016 January.jpg](https://commons.wikimedia.org/wiki/File:Liuhe_Pagoda_2016_January.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 杭州奥体中心体育场 | Charlie fong | [Hangzhou Olympic Sports Center Stadium2021.jpg](https://commons.wikimedia.org/wiki/File:Hangzhou_Olympic_Sports_Center_Stadium2021.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 杭州大剧院 | 钉钉 | [Hangzhou Grand Theatre.jpg](https://commons.wikimedia.org/wiki/File:Hangzhou_Grand_Theatre.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 杭州来福士中心 | Simon Wade | [Hangzhou Raffles 20180708.jpg](https://commons.wikimedia.org/wiki/File:Hangzhou_Raffles_20180708.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 三潭印月 · 三石塔 | Hangzhou West Lake, Ten Thousand Strangers | [Three Pools Mirroring the Moon.jpg](https://commons.wikimedia.org/wiki/File:Three_Pools_Mirroring_the_Moon.jpg) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 杭州国际会议中心 | 钉钉 | [Hangzhou International Conference Center, Zhejiang.jpg](https://commons.wikimedia.org/wiki/File:Hangzhou_International_Conference_Center,_Zhejiang.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 杭州奥体中心网球中心 | Charlie fong | [Tennis Center in Hangzhou Olympic Sports Expo Center.jpg](https://commons.wikimedia.org/wiki/File:Tennis_Center_in_Hangzhou_Olympic_Sports_Expo_Center.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| 岳王庙 · 忠烈祠 | Morio | [Zhonglieci 2016 January.jpg](https://commons.wikimedia.org/wiki/File:Zhonglieci_2016_January.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

## 图形库与构建工具

| 软件 | 用途 | 许可 |
| --- | --- | --- |
| Three.js r174（含 OrbitControls 与 GLTFLoader） | 渲染器、交互相机及模型加载 | [Three.js 的 MIT 全文](licenses/three-MIT.txt) |
| Earcut 2.2.4，Mapbox | Three.js 多边形三角化实现所基于的算法 | [ISC 全文](licenses/earcut-ISC.txt) |
| fflate 0.8.2，Arjun Barrett | 杭州、上海模块通过 Three.js 所附版本解压内嵌的城市数据 | [MIT 全文](licenses/fflate-MIT.txt) |
| esbuild 0.25.12，Evan Wallace | 将 JavaScript 打包到离线 HTML | [MIT 全文](licenses/esbuild-MIT.txt) |

[许可文本目录](licenses/)内另附 ODbL 1.0、CC BY 2.0、CC BY 4.0、CC BY-SA 4.0 和 CC0 1.0。

# 에셋 출처

- `assets/v4/`는 이 저장소에서 사용하는 원본 가상 우주 아트입니다. 외부 사진, 게임 캡처, 외부 텍스처를 사용하지 않았습니다.
- `assets/build_v4.py`는 NumPy와 Pillow를 사용해 방향 공간을 직접 샘플링합니다. 기존 이미지를 업스케일하지 않습니다. 각 `.cube` 파일은 28바이트 헤더 뒤에 독립적으로 디코딩 가능한 WebP 면 여섯 개를 보관합니다. 순서는 front, right, back, left, up, down입니다.
- `assets/v4/manifest.json`에 원본·큐브·표면별 해상도, 전송 바이트, SHA-256과 기존 에셋 참조를 기록했습니다. 8K WebP 원본은 검수용이며 페이지가 자동 다운로드하지 않습니다.
- 기존 `assets/v2/` 배경·표면과 실내 큐브는 기존 저장소 아트입니다. 생성 코드는 `assets/build_v2.py`와 `assets/render_bridge.py`에서 확인할 수 있습니다.
- `qa/pr09/`의 비교·접촉 시트와 품질 창 캡처는 저장소 소스를 실제 Chromium에서 렌더링해 작성했습니다.

- PR10 함교, 좌석, 계기판과 라운지는 `bridge-room.js`에서 생성하는 프로젝트 원본 메시입니다. 금속·직물 디테일은 셰이더로 계산합니다. 별도 모델·외부 사진·텍스처 파일을 포함하지 않습니다.

- PR11의 마리 에반스는 아스테리아 함교를 위해 제작한 성인 캐릭터의 독자적 팬 프로젝트 해석입니다. `marie-rig.js`가 메시와 관절 동작을 만들며, `node assets/build_marie.cjs`가 동일한 두 메시를 재생성 가능한 GLB로 내보냅니다. 도움을 준 외부 모델, 텍스처, 캡처 또는 글꼴은 에셋에 포함하지 않았습니다. 재질은 정점 색상과 절차형 조명으로 만들었습니다.
- `qa/pr11/turnaround.webp`는 해당 GLB를 Blender로 렌더한 정면·3/4·측면·후면 검토 이미지입니다. 원본 렌더 명령은 `blender -b --python assets/render_marie_review.py`입니다.

## v4 정적 배포

PR15에서 외부 에셋을 추가하지 않았습니다. 배포 ZIP의 파일별 해시 목록과 이 문서를 함께 보관하십시오. JS/Python 생성 소스는 ZIP의 `assets/`에 포함되며, 실행 화면의 렌더링과 오프라인 에셋은 외부 글꼴·CDN·이미지 서버를 필요로 하지 않습니다.

## 마리 에반스 Ver13

- `assets/crew/marie-v13.bin`은 사용자가 제공한 `MARIE_3D_Portrait_Lab_v13.zip`의 `tools/data.js`에서 추출했습니다. 원본 Maid.fbx와 텍스처의 제공 라이선스는 CC0 1.0 Universal입니다. 마리의 헤드피스와 스타일 텍스처는 Ver13 프로젝트의 작업물입니다.
- 함교용 에셋에는 Ver13의 메시, 67개 골격, 마리 텍스처 및 눈 깜박임 모프가 포함됩니다. 메시를 인덱싱하고 텍스처를 최대 1024px WebP로 재인코딩했습니다. 원본 패키지로부터 `python assets/build_marie_v13.py /path/to/tools/data.js`로 생성할 수 있습니다.

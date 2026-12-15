# 한 마이크로 녹음한 합창 분석

2026년 12월 15일. [M0TET 논문](https://arxiv.org/abs/2612.08680)과 [VESPA 논문](https://arxiv.org/abs/2612.13907)은 프리프린트다. 저자 공개 코드의 라이선스는 MIT이며 아래 가중치는 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)이다. 비상업적 사용을 위한 별도 선택 파일로 두었다. 제품 빌드에 가중치가 들어가지 않는다. 상업적 사용에는 별도 허락을 확인해야 한다.

## 사용

1. 반주 없는 합창을 녹음하거나 수강생 트랙으로 가져온다. 여러 사람이 같은 마이크로 녹음하면 곡 연습에서 합창 설정을 켠다. 개별 트랙을 이미 갖고 있다면 성부별 리허설에서 원음을 쓴다.
2. 0.5~90초를 선택하고 테이크 복습 → 한 마이크로 녹음한 합창에서 아래 절차로 만든 ZIP을 지정한다. 현재 수강생의 기기 내 저장소에만 보관하며 수업 자료 백업에는 모델을 넣지 않는다.
3. 선택 구간 성부 분리를 누른다. 원음과 추정 결과를 같이 저장하고 개인 음정 평가는 보류한다. 각 성부를 들어 보고 WAV와 시간별 F0 CSV를 따로 저장할 수 있다. 모델 제거는 이미 저장된 분석 결과에 영향을 주지 않는다.

## 공개본으로 로컬 변환

[M0TET 코드](https://github.com/Junst/M0TET/tree/f5b415c14178d34937b959e9fd683982c9ce0fb7)와 [VESPA 코드](https://github.com/Junst/VESPA/tree/fcde7bfbd0ccf0e1ed90c166fc0736ac98057f35)를 별도 작업 폴더에 받는다. [M0TET 가중치](https://huggingface.co/solbon1212/m0tet/tree/93bb9b5bb27f3827f28c080819d6bcb3d6a5186b)는 루트 PQ-STFT 버전을 사용한다. [VESPA 가중치](https://huggingface.co/solbon1212/vespa/tree/08e1ae1386e04ef4d4130cb025641bd99cb32621)는 head만 필요하다. 모델 파일과 공개 코드에만 인터넷 접근이 필요하다.

```bash
converter="$PWD/tools/convert-ensemble.py"
mkdir -p .dev/ensemble/weights/{m0tet,vespa/head}
cd .dev/ensemble
git clone https://github.com/Junst/M0TET.git
git -C M0TET checkout --detach f5b415c14178d34937b959e9fd683982c9ce0fb7
git clone https://github.com/Junst/VESPA.git
git -C VESPA checkout --detach fcde7bfbd0ccf0e1ed90c166fc0736ac98057f35
python3 -m venv .env
.env/bin/python -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
.env/bin/python -m pip install numpy scipy pyyaml safetensors huggingface_hub soundfile onnx onnxruntime onnxscript
for name in train_config.yaml model.safetensors; do
  curl -fLsS "https://huggingface.co/solbon1212/m0tet/resolve/93bb9b5bb27f3827f28c080819d6bcb3d6a5186b/$name" -o "weights/m0tet/$name"
done
for name in config.json model.safetensors; do
  curl -fLsS "https://huggingface.co/solbon1212/vespa/resolve/08e1ae1386e04ef4d4130cb025641bd99cb32621/head/$name" -o "weights/vespa/head/$name"
done
PYTHONPATH=M0TET:VESPA HF_HUB_OFFLINE=1 .env/bin/python "$converter" weights ensemble.zip
```

[변환기](../tools/convert-ensemble.py)는 네 파일의 SHA-256과 64·211프레임에서 PyTorch 및 ONNX의 모든 출력을 대조한다. 시험 시 피치 로짓의 최대 절대 차이는 약 0.0000153, 마스크는 0.00000155였다. 출력의 ZIP 생성 시각과 변환기 버전에 따라 패키지 해시가 달라질 수 있다. 변환 시 Python 3.13, PyTorch CPU 2.15.0, ONNX Runtime 1.32.0을 사용했다. 브라우저는 앱의 ONNX Runtime Web을 사용한다.

## 기기 내 처리와 한계

[신호 처리](../src/audio/choir.ts)와 [워커](../src/audio/choir.worker.ts)가 44.1 kHz, 256샘플 이동, 4096·16384점 시간 주파수 특성, 최대 5성부의 Viterbi 경로, 배음 사전 분포와 2048점 마스크 복원을 처리한다. 긴 구간은 앞뒤 문맥을 붙여 나누고 겹치는 구간의 성부 순서를 맞춘다. 원 논문의 전체 문맥 결과와 수치가 같다고 가정하지 않는다. 비슷한 음색, 같은 높이, 무성음, 교차 구간에서 성부의 순서가 바뀌거나 소리가 샐 수 있다. 성부 번호로 개인 신원이나 성종을 추정하지 않는다.

[브라우저 시험](../tests/ensemble.py)은 [VocalSet](https://zenodo.org/records/1442513) f1_scales_straight_a와 m5_arpeggios_straight_u의 1~4초를 같은 비율로 혼합한다. 분리 뒤 132,300샘플씩 두 출력이 생성됐다. 각 원음 대비 SI-SDR은 6.77 → 19.67 dB, −6.63 → 12.02 dB였다. 한 쌍에 대한 동작 확인이며 다른 중창이나 녹음실에서의 성능은 검증되지 않았다. 재현 시 개발 서버를 실행하고 프로젝트 루트에서 다음 명령을 사용한다.

```bash
STVORHY_URL=http://127.0.0.1:1420 .venv-test/bin/python tests/ensemble.py .dev/ensemble/ensemble.zip
```

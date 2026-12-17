<p align="center">
  <img src="./assets/logo.svg" alt="wherry logo" width="88" />
</p>

<h1 align="center">wherry</h1>

<p align="center">
  기존 서버를 위한 SSH 배포 & 롤백. 의존성 0개, 서버 변경 없음.
</p>

<p align="center">
  <a href="./README.md">English</a> | 한국어
</p>

> **상태: 초기 스캐폴딩 (WIP).** 현재 설계 단계이며 구현된 명령어는 아직
> 없습니다. 아래 내용은 현재 동작이 아니라 지향하는 방향입니다.

## 왜 wherry인가

- **제자리 교체.** 대상 경로 옆에 `.tmp`로 업로드한 뒤 `mv`로 교체합니다.
  심볼릭 링크도, 릴리스 디렉터리도, 서버 구조 변경도 없습니다.
- **의존성 0개.** Node.js 내장 모듈과 이미 설치된 `git`, `ssh`, `rsync`만
  사용합니다.
- **사람이 확인하는 안전장치.** 서버를 건드리기 전에 변경 내용을 보여 주고
  확인을 받습니다.
- **파일과 폴더 지원.** 단일 산출물이든 디렉터리 전체든 배포할 수 있습니다.

## 하지 않는 것 (Non-goals)

- 다중 서버 오케스트레이션
- 프레임워크별 레시피
- 원격 빌드
- Windows 대상 서버
- 무중단 폴더 교체

## 요구 사항

- Node.js `>=22` (잠정)
- `ssh`로 접속 가능하고 `rsync`가 설치된 Linux 대상 서버

## 기여 & 라이선스

기여를 환영합니다. [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고하세요.
[MIT 라이선스](./LICENSE)로 배포됩니다.

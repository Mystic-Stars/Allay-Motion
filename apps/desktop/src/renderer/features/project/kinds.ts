// 工程的三种：图标和名字（顶栏的工程名、最近的工程、“新建”页用同一组）。
import { File, FilmSlate, ImageSquare, SquaresFour, type Icon } from '@phosphor-icons/react';
import type { ProjectKind } from '../../../shared/project';

export const KIND_ICONS: Readonly<Record<ProjectKind, Icon>> = { template: SquaresFour, animation: FilmSlate, cover: ImageSquare };

/** 旧版本记下的最近工程没有种类 */
export const kindIcon = (kind: ProjectKind | undefined): Icon => (kind ? KIND_ICONS[kind] : File);

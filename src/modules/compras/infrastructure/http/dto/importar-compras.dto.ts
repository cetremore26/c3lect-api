import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_FILAS_IMPORTACION } from '../../../../../shared/domain/importacion.util';
import { FilaCompraImport } from '../../../domain/importar-compras.util';

export class FilaCompraImportDto implements FilaCompraImport {
  @ApiProperty({ example: '2026-10-26' })
  @IsDateString()
  fecha: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  marca: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  modelo: string;

  @ApiProperty({ description: 'Estilo (variante); puede venir vacío' })
  @IsString()
  @MaxLength(80)
  estilo: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  cantidad: number;

  @ApiProperty()
  @IsInt()
  @Min(0)
  costoUnitario: number;

  @ApiProperty({
    description:
      'Reloj, Perfume o Accesorio (sin distinguir mayúsculas); una inválida sale como fila con error, no como 400',
  })
  @IsString()
  categoria: string;
}

export class ImportarComprasDto {
  @ApiProperty({ type: [FilaCompraImportDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FILAS_IMPORTACION)
  @ValidateNested({ each: true })
  @Type(() => FilaCompraImportDto)
  filas: FilaCompraImportDto[];
}

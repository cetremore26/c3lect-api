import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_FILAS_IMPORTACION } from '../../../../../shared/domain/importacion.util';
import { FilaPrecioImport } from '../../../domain/importar-precios.util';

export class FilaPrecioImportDto implements FilaPrecioImport {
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

  @ApiPropertyOptional({ description: 'Solo genera un aviso, nunca cambia' })
  @IsOptional()
  @IsInt()
  @Min(0)
  costoUnitario?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  costoAdicional?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  precioPublico?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  precioCierre?: number;
}

export class ImportarPreciosDto {
  @ApiProperty({ type: [FilaPrecioImportDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FILAS_IMPORTACION)
  @ValidateNested({ each: true })
  @Type(() => FilaPrecioImportDto)
  filas: FilaPrecioImportDto[];
}

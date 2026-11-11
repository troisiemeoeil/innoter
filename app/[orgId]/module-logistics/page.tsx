'use client';
import MainLayout from '@/components/layout/main-layout';
import { SidebarTrigger } from '@/components/ui/sidebar';
import LogisticsWorkspace from '@/components/common/logistics/workspace';

export default function ModuleLogistics() {
   return (
      <MainLayout>
         <div className=" flex flex-col items-start p-1 gap-2">
            <SidebarTrigger className="" />
            <div className="flex w-full border border-b-1 gap-1"></div>
         </div>
         <div className="w-full h-full ">
            <LogisticsWorkspace />
         </div>
      </MainLayout>
   );
}
